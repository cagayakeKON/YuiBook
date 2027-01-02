import { report } from '../../diagnostics.ts'
import { attempt, background, fallback, handleFailure } from '../../errors.ts'
import type { AudioPlayer } from '../types.ts'
import { deviceKind } from './device.ts'
import { createPieces, type OpenSound, type Place } from './pieces.ts'

const optional = { area: 'player', code: 'app.capability', level: 'warning', recovering: true } as const
/** 这个地址放不了，还有别的可以试 */
const another = { area: 'player', code: 'playback.failed', level: 'warning', recovering: true } as const
/** 点下去到出声超过这么多毫秒，就记一笔 */
const SLOW = 1500
/** 差这么多秒以内，就是停在原处 */
const SAME = 0.05

/** 一瞬间的无声 */
const SILENCE = 'data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='

/** 这一段还剩这么多秒，就去切下一段 */
const SOON = 60

/** 已经下载的录音怎么放：本机对象、Service Worker 分段、从本机切出来的小段、云端的同一份 */
const WAYS = ['direct', 'worker', 'piece', 'online'] as const
interface Route {
  url: string
  path?: string
  remote?: string | null
  pieces?: ReturnType<typeof createPieces>
  /** 试过放不了的 */
  refused: Set<(typeof WAYS)[number]>
}
/**
 * 苹果设备在已经载入的声音里跳过去，或者停下再接着放，正好 1 倍速时开头少 120 到 270 毫秒（iOS 18 真机量过）。
 * 重新载入的不少，倍速差一点点的也不少。
 */
const clips = () => ['ipad', 'iphone'].includes(deviceKind())
/** 不能重新载入的，1 倍速改用这个 */
const NEARLY_ONE = 1.001
const unsupported = (error: unknown) => error instanceof DOMException && error.name === 'NotSupportedError'

/** 全应用只有一个播放器，不会两个声音叠在一起 */
export function createAudio(local?: (url: string) => Blob | undefined, online?: (url: string) => Promise<string | null>, open?: OpenSound): AudioPlayer {
  const el = new Audio()
  el.preload = 'auto'
  let used = false
  let turn = 0
  let phase: 'idle' | 'preparing' | 'starting' | 'crossing' = 'idle'
  /** 播放器里现在是哪个地址 */
  let now: Place = { source: '', at: 0 }
  /** 要去录音的第几秒，还没有到 */
  let aim: number | null = null
  let speed = 1
  let wanted = false
  let route: Route | undefined
  /** 换了别的录音，上一份切出来的小段 */
  let old: Route['pieces']
  /** 已经去切过的下一段。切不成的等放到那里再试，不每秒试几次 */
  let ahead: number | undefined
  /** 已经备过的录音。画面每次更新都会再叫一次 */
  let prepared: string | undefined
  const sw = local && typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
  sw?.addEventListener('message', (event) => {
    if (!sw.controller || event.source !== sw.controller || event.data?.type !== 'yuibook-audio') return
    if (!route || route.path !== event.data.path) return
    const data = local?.(route.url)
    event.ports[0]?.postMessage(data ?? null)
  })
  const broken = new Set<(cause?: unknown) => void>()
  const notify = (cause?: unknown) => {
    turn++
    for (const listener of broken) listener(cause)
  }
  // 启动失败由 play() 的拒绝处理。不要让同一次 error 事件中断备用地址的尝试。
  el.addEventListener('error', () => {
    if (phase === 'idle' && el.error) notify(el.error)
  })
  /** 放到录音的第几秒 */
  const time = () => aim ?? now.at + el.currentTime
  /** 在这台设备上，重新载入很快。边下边听的要再等一次网络 */
  const near = (place: Place) => place.source.startsWith('blob:') || place.source === route?.path
  /** 这次要不要重新载入。锁屏时换文件可能接不上，照旧直接跳 */
  const afresh = (place: Place) => near(place) && clips() && !globalThis.document?.hidden
  const pace = () => (speed === 1 && clips() && !near(now) ? NEARLY_ONE : speed)
  /** 换成这个地址。已经是它、也没有出错的，留着读好的部分 */
  function point(place: Place, again = false) {
    now = place
    ahead = undefined
    const { href, origin, protocol } = new URL(place.source, location.href)
    if (again || el.src !== href || el.error) {
      const away = /^https?:$/.test(protocol) && origin !== location.origin ? 'use-credentials' : null
      if (el.crossOrigin !== away) el.crossOrigin = away
      el.src = place.source
    }
    // 播放器已经不用旧的了，这时才能放掉
    old?.keep()
    old = undefined
    if (place.next !== undefined) route?.pieces?.keep(place)
  }
  /** 去要去的那一秒。开头还没有读进来的，等读进来再去 */
  function land() {
    el.onloadedmetadata = null
    if (aim === null) return
    if (el.readyState < 1) {
      el.onloadedmetadata = land
      return
    }
    const at = Math.max(0, aim - now.at)
    aim = null
    // 停在原处接着放时不重新定位，不然边下边听的要再取一次。
    if (Math.abs(el.currentTime - at) > SAME) el.currentTime = at
  }
  async function start(place: Place, from: number) {
    point(place, afresh(place))
    el.playbackRate = pace()
    aim = from
    land()
    const mine = turn
    await el.play()
    if (mine !== turn) return
    aim = null
    // 有的浏览器刚读进来时定位不算数，出声以后再看一次。
    if (Math.abs(time() - from) > 0.5) el.currentTime = Math.max(0, from - now.at)
    el.playbackRate = pace()
  }
  /** 不是新点的，接着放 */
  function carry(go: () => Promise<void>) {
    const mine = ++turn
    void attempt(go, { area: 'player', code: 'playback.failed', level: 'error', visible: true }).then((result) => {
      if (!result.ok && mine === turn && !el.error) notify(result.error)
    })
  }
  /** 声音要等一会儿才有的，先放一段无声的占住播放器 */
  function quiet() {
    if (used) return
    point({ source: SILENCE, at: 0 })
    aim = null
    void attempt(() => el.play(), optional).then((result) => {
      if (result.ok) used = true
    })
  }
  /** 只把开头读进来，不出声。读不了的和 play() 说成同一种错 */
  function load(place: Place, from?: number) {
    return new Promise<void>((resolve, reject) => {
      const over = new AbortController()
      const on = (type: string, then: () => void) =>
        el.addEventListener(
          type,
          () => {
            over.abort()
            then()
          },
          { signal: over.signal },
        )
      const done = () => {
        aim = from ?? null
        land()
        resolve()
      }
      on('loadedmetadata', done)
      on('error', () => reject(new DOMException('', el.error?.code === 4 ? 'NotSupportedError' : 'AbortError')))
      aim = null
      point(place)
      if (el.readyState < 1) return
      over.abort()
      done()
    })
  }
  /** 依次试这份录音的几个地址。走不通的排到后面，下次直接从走得通的开始，不再每次从头等一遍 */
  async function through(url: string, from: number, mine: number, use: (place: Place) => Promise<unknown>) {
    if (route?.url !== url) {
      const file = local?.(url)
      old = route?.pieces ?? old
      route = { url, refused: new Set(), pieces: open && file && createPieces(file, open) }
    }
    const at = route
    const sourceOf = {
      direct: () => url,
      worker: () => {
        if (!sw?.controller) return null
        at.path ??= `/__yuibook_audio/${crypto.randomUUID()}`
        return at.path
      },
      piece: () => at.pieces?.at(from),
      online: () => (navigator.onLine === false ? null : (at.remote ?? online?.(url))),
    }
    let failure: unknown
    for (const way of [...WAYS.filter((w) => !at.refused.has(w)), ...WAYS.filter((w) => at.refused.has(w))]) {
      let found: string | Place | null | undefined
      try {
        const given = sourceOf[way]()
        // 有现成的地址就不隔一拍：iPad 上隔了一拍，浏览器就不认这次点击了
        found = given instanceof Promise ? await given : given
      } catch (error) {
        if (mine !== turn) return
        // 取云端地址失败照旧报出去。切不开的，换下一种
        if (way !== 'piece') throw error
        handleFailure(error, another)
        at.refused.add(way)
        continue
      }
      if (mine !== turn) return
      if (!found) continue
      const place = typeof found === 'string' ? { source: found, at: 0 } : found
      if (way === 'online') at.remote = place.source
      if (failure) handleFailure(failure, another)
      try {
        await use(place)
        if (mine === turn) at.refused.delete(way)
        return
      } catch (error) {
        if (mine !== turn || !unsupported(error)) throw error
        at.refused.add(way)
        if (way === 'online') at.remote = null
        failure = error
      }
    }
    throw failure
  }
  /** 一段放完了，接着放下一段。锁屏时下一段也要已经切好，才能马上接上 */
  async function cross() {
    if (!route || typeof now.next !== 'number') return
    const mine = ++turn
    phase = 'crossing'
    aim = now.next
    try {
      // 等的时候可能又跳回了前一句
      await through(route.url, now.next, mine, (place) => start(place, aim ?? time()))
    } catch (error) {
      if (mine === turn) notify(error)
    } finally {
      if (mine === turn) phase = 'idle'
    }
  }
  el.addEventListener('timeupdate', () => {
    const { next } = now
    if (phase !== 'idle' || el.ended || typeof next !== 'number' || ahead === next || next - time() > SOON) return
    ahead = next
    const coming = route?.pieces?.at(next)
    if (coming instanceof Promise) void background(coming, another)
  })
  el.addEventListener('ended', () => {
    if (wanted && phase === 'idle') void cross()
  })
  return {
    hold() {
      if (used) return
      // 换成了无声的，正在备的录音就不算数了。
      turn++
      phase = 'idle'
      prepared = undefined
      quiet()
    },
    prepare(url, from = 0) {
      if (phase === 'starting' || phase === 'crossing' || !el.paused || prepared === url || !local?.(url)) return
      prepared = url
      const mine = ++turn
      phase = 'preparing'
      void background(async () => {
        try {
          await through(url, from, mine, (place) => load(place, from))
        } catch (error) {
          // 已经改放别的了，读到一半停下不算失败。
          if (mine === turn) throw error
        } finally {
          if (mine === turn) phase = 'idle'
        }
      }, another)
    },
    async play(url, from, rate, meta) {
      const mine = ++turn
      phase = 'starting'
      wanted = true
      speed = rate
      const asked = performance.now()
      let tried = false
      const begin = (place: Place) => {
        tried = true
        return start(place, from)
      }
      try {
        const recording = meta?.category === 'recording' && url.startsWith('blob:') && local?.(url)
        // 放过的不用再备。再备一次会把停下的位置挪走
        if (recording) prepared = url
        const going = recording ? through(url, from, mine, begin) : begin({ source: url, at: 0 })
        // 要等一会儿才有地址。iPad 只认点下去的这一拍，先占住。
        if (!tried) quiet()
        await going
        if (mine !== turn) return
        used = true
        const ms = Math.round(performance.now() - asked)
        if (ms > SLOW) report({ area: 'player', code: 'playback.slow', level: 'warning', recovering: true, ms })
      } finally {
        if (mine === turn) phase = 'idle'
      }
    },
    resume() {
      wanted = true
      if (!el.paused || phase === 'crossing') return
      if (el.ended && typeof now.next === 'number') {
        void cross()
        return
      }
      if (afresh(now)) return carry(() => start(now, time()))
      land()
      carry(() => el.play())
    },
    pause() {
      turn++
      phase = 'idle'
      wanted = false
      el.onloadedmetadata = null
      el.pause()
    },
    seek(at) {
      aim = at
      // 正在换下一段的，换好了再去
      if (phase === 'crossing') return
      if (phase === 'idle' && !el.paused && afresh(now)) carry(() => start(now, at))
      else land()
    },
    setRate(rate) {
      speed = rate
      el.playbackRate = pace()
    },
    time,
    ended: () => el.ended && typeof now.next !== 'number',
    onTime: (listener) => el.addEventListener('timeupdate', listener),
    onBroken: (listener) => {
      broken.add(listener)
    },
  }
}

/** 读出一个音频文件有多长。读不出来就是 null */
export function audioDuration(file: Blob): Promise<number | null> {
  const url = URL.createObjectURL(file)
  return new Promise<number | null>((resolve) => {
    const probe = new Audio()
    probe.preload = 'metadata'
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : null)
    probe.onerror = () => resolve(null)
    probe.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/** 把一小段录音解开，只要声音有多大。合成一个声道，8000 次一秒就够 */
export async function soundWave(file: Blob): Promise<{ samples: Float32Array; rate: number } | null> {
  if (typeof OfflineAudioContext === 'undefined') return null
  const open = (rate: number) => new OfflineAudioContext(1, 1, rate)
  return fallback(
    async () => {
      let context: OfflineAudioContext
      try {
        context = open(8000)
      } catch {
        context = open(44100)
      }
      const wave = await context.decodeAudioData(await file.arrayBuffer())
      return wave && { samples: wave.getChannelData(0), rate: wave.sampleRate }
    },
    null,
    optional,
  )
}
