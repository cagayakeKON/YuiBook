import { attempt, fallback, handleFailure } from '../../errors.ts'
import type { AudioPlayer } from '../types.ts'

const optional = { area: 'player', code: 'app.capability', level: 'warning', recovering: true } as const

/** 一瞬间的无声 */
const SILENCE = 'data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='

/** 全应用只有一个播放器，不会两个声音叠在一起 */
export function createAudio(local?: (url: string) => Blob | undefined, online?: (url: string) => Promise<string | null>): AudioPlayer {
  const el = new Audio()
  el.preload = 'auto'
  let used = false
  let turn = 0
  let starting = false
  let route: { url: string; path: string } | undefined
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
    if (!starting && el.error) notify(el.error)
  })
  function start(url: string, from: number, rate: number) {
    const { href, origin, protocol } = new URL(url, location.href)
    if (el.src !== href || el.error) {
      const away = /^https?:$/.test(protocol) && origin !== location.origin ? 'use-credentials' : null
      if (el.crossOrigin !== away) el.crossOrigin = away
      el.src = url
    }
    el.playbackRate = rate
    el.onloadedmetadata = null
    if (el.readyState >= 1) el.currentTime = from
    else
      el.onloadedmetadata = () => {
        el.onloadedmetadata = null
        el.currentTime = from
      }
    return el.play()
  }
  return {
    hold() {
      if (used) return
      el.src = SILENCE
      void attempt(() => el.play(), optional).then((result) => {
        if (result.ok) used = true
      })
    },
    async play(url, from, rate, meta) {
      const mine = ++turn
      starting = true
      if (route?.url !== url || !sw?.controller) route = undefined
      const recording = meta?.category === 'recording' && url.startsWith('blob:') && local?.(url)
      const playLocal = async (source: string) => {
        try {
          await start(source, from, rate)
          return null
        } catch (error) {
          if (mine !== turn || !recording || !(error instanceof DOMException && error.name === 'NotSupportedError')) throw error
          return error
        }
      }
      try {
        // 同一录音已通过本机分段播放，跳句时沿用当前地址。
        let failure = await playLocal(route?.path ?? url)
        if (mine !== turn) return
        if (failure && !route && sw?.controller) {
          handleFailure(failure, optional)
          route = { url, path: `/__yuibook_audio/${crypto.randomUUID()}` }
          failure = await playLocal(route.path)
        }
        if (mine !== turn) return
        if (failure) {
          route = undefined
          const remote = online && navigator.onLine !== false && (await online(url))
          if (mine !== turn) return
          if (!remote) throw failure
          handleFailure(failure, { area: 'player', code: 'playback.failed', level: 'warning', recovering: true })
          await start(remote, from, rate)
        }
        if (mine !== turn) return
        used = true
        if (Math.abs(el.currentTime - from) > 0.5) el.currentTime = from
        el.playbackRate = rate
      } finally {
        if (mine === turn) starting = false
      }
    },
    resume() {
      if (!el.paused) return
      const mine = ++turn
      void attempt(() => el.play(), { area: 'player', code: 'playback.failed', level: 'error', visible: true }).then((result) => {
        if (!result.ok && mine === turn && !el.error) notify(result.error)
      })
    },
    pause() {
      turn++
      starting = false
      el.onloadedmetadata = null
      el.pause()
    },
    seek(at) {
      el.currentTime = at
    },
    setRate(rate) {
      el.playbackRate = rate
    },
    time: () => el.currentTime,
    ended: () => el.ended,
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
