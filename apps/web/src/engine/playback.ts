import { createStore } from 'zustand/vanilla'
import { ASIDE } from '../data/queries/shelf.ts'
import type { AudioPlayer } from '../platform/index.ts'
import type { ShortText } from './speech/key.ts'

/** 一句的声音在哪个文件的哪一段 */
export interface Sound {
  /** Promise 是正在从本机取出来；null 表示录音丢失，停止并提示重试 */
  url: string | null | Promise<string | null>
  from: number
  to: number
  /** 时间是真的，不是估计的。连续播放时跳过估计的 */
  timed: boolean
  /** 真实音频文件标识与版本，供 Android 原生缓存与防串音校验 */
  fileId?: string
  version?: string | number
}
/** 念好的一段：在哪个文件的第几秒到第几秒 */
export interface Piece {
  url: string
  from: number
  to: number
  fileId?: string
  version?: string | number
}
/** quiet 没有字，停一下就过去；error 念不了，null 是用户自己不念了 */
export type Aloud = Piece | 'quiet' | { error: string | null }
/** 一本书能播放的样子：每句的文字、开始时间和声音 */
export interface Track {
  lang: string
  /** 有几句 */
  count: number
  /** 第几句的文字。那一章还没有读进来时是 null，先叫 load */
  text(index: number): string | null
  load?(index: number): Promise<void>
  /** 画时间轴用的：每句从第几秒开始，一共多长 */
  starts: readonly number[]
  duration: number
  /** 第几句的录音。null 是录音里没有这一章，用朗读。整个不写，就是没有录音 */
  sound?(index: number): Sound | null
  /** 从这一句开始连续播放时，真正从哪一句开始 */
  from?(index: number): number
}
/** 单独念的一小段：一句原句、一个词、一次试听。念完就停，后面不接别的 */
export interface Clip extends ShortText {
  /** 试听声音时，指定用哪一种 */
  voice?: string
  /** 试听按钮的标记，同一声音可以是默认项或指定项。 */
  sampleId?: string
  bookId?: string
  index?: number
}
export interface PlaybackState {
  bookId: string | null
  /** 正在读第几句，停下来时是停在第几句 */
  index: number
  playing: boolean
  /** 只读这一句 */
  one: boolean
  /** 读完一句，正在留时间跟读 */
  waiting: boolean
  /** 录音正在读原文里没有的内容，例如印在插图里的字 */
  aside: boolean
  /** 点了播放，声音还没有拿到 */
  making: boolean
  /** 正在连续听这本书，停着也算。关掉、念完了就不算 */
  bar: boolean
  /** 真的在出声。点了还在等声音时不是，两句中间停着时也不是 */
  sounding: boolean
  /** 正在单独念的一小段，还在等它的声音也算。书这时停着，念完也不会自己接着读 */
  clip: Clip | null
}
/** 连播间隙和生成中的短音都要保留调音量的操作。 */
export const usesVolumeKeys = (s: PlaybackState): boolean => s.playing || s.clip !== null || s.making || s.waiting

export interface PlaybackOptions {
  rate: number
  loop: boolean
  gap: boolean
}
/** away 是录音还在云端，现在拿不到 */
export type PlaybackError = 'player.blocked' | 'player.away'
export interface PlaybackPorts {
  audio: AudioPlayer
  track(bookId: string, correction?: boolean): Track | null
  options(): PlaybackOptions
  /** 是否允许在阅读画面之外继续或启动整书播放（后台播放策略） */
  allowOutside?: () => boolean
  /** 念一句。已经在手上的马上给，要等的给 Promise。alone：只听这一句，不是一句接一句 */
  aloud(clip: Clip, alone: boolean): Aloud | Promise<Aloud>
  /** 正在念这一句，后面的可以先做好 */
  ahead(bookId: string, index: number): void
  onSentence(bookId: string, index: number): void
  /** 将原生播放器回调的 sentenceId 映射回当前书中的真实全书下标，找不到返回 -1 */
  indexOf?(bookId: string, sentenceId: string): number
  onError(code: PlaybackError, cause?: unknown): void
  /** 连续播放时，这一句念不了，停下来了。goOn 仅在当前上下文仍有效且符合后台播放策略时生效 */
  onStuck(bookId: string, index: number, code: string, goOn: () => void): void
  /** 离开书、切书或关闭后台播放条时通知，用于作废过期的继续提示 */
  onContextChange?: () => void
}

const TICK = 60
const END_MARGIN = 0.03
/** 边下边听的，在这个网站自己的或者另选的同步服务器上 */
const FROM_CLOUD = /^(?:https?:\/\/[^/]+)?\/api\//
/** 没有字的句子停这么久 */
const QUIET = 700
/** 两句在同一个文件里挨着，差这么多秒以内就不用停下来 */
const FLOWING = 0.3
const REST = { waiting: false, aside: false, making: false } as const
const idle: PlaybackState = { bookId: null, index: 0, playing: false, one: false, ...REST, bar: false, sounding: false, clip: null }

export type Playback = ReturnType<typeof createPlayback>
export function createPlayback(ports: PlaybackPorts) {
  const store = createStore<PlaybackState>(() => idle)
  const { getState: get, setState: set } = store
  /** 每次开始都换一个号，旧的回调看到号不对就什么也不做 */
  let turn = 0
  /** 每次离书、切书或关闭后台条递增，用来作废旧上下文的继续播放回调 */
  let context = 0
  let ticker: ReturnType<typeof setInterval> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  /** 这一句快放完了，到点再看一次 */
  let soon: ReturnType<typeof setTimeout> | undefined
  let onTick: (() => void) | null = null
  /** 播放器里现在是哪个文件 */
  let playing: string | null = null
  /** 正在念的这一句。放录音时是 null */
  let piece: Piece | null = null
  const recordingListeners = new Set<(bookId: string, audioId: string) => void>()
  let pendingRecording: { bookId: string; audioId: string } | null = null
  function recordingStarted() {
    if (!pendingRecording) return
    const { bookId, audioId } = pendingRecording
    pendingRecording = null
    for (const listener of recordingListeners) listener(bookId, audioId)
  }
  /** 正开着哪一本书的阅读画面 */
  let reading: string | null = null
  const canPlay = (bookId: string): boolean => reading === bookId || (ports.allowOutside?.() ?? true)
  const invalidate = () => {
    context++
    ports.onContextChange?.()
  }
  ports.audio.onTime(() => onTick?.())
  // 没有在放时出的错（例如换文件时），放的那一步自己会说
  ports.audio.onBroken((cause) => onTick && broken(cause))
  // Android 原生 Media3 接管时间线时，将锁屏暂停、蓝牙上下句、来电/拔耳机与自然结束同步回前端状态
  // 严格按 bookId + sentenceId 映射全书下标；独立试听 clip 不改书的阅读进度
  ports.audio.onNativeSync?.((native) => {
    const cur = get()
    if (cur.clip) {
      // 切词或重播时，上一段的 pause() 仍会回传 ended。只处理本次点读的事件。
      if (native.bookId !== '__clip__' || native.sentenceId !== `clip-${turn}`) return
      if (native.playing) {
        audible(true)
        if (!native.error && !native.ended && !native.buffering && !native.waitingGap) recordingStarted()
      }
      if (native.ended || native.error || (cur.sounding && !native.playing && !native.waitingGap && !native.buffering && native.pauseReason)) stop()
      return
    }
    if (!cur.bookId || (native.bookId && native.bookId !== cur.bookId)) return
    if (native.error) {
      broken(new Error(native.error))
      return
    }
    // 切换音源、定位时旧队列的暂停回执不能打断刚发出的播放请求。
    if (starting && !native.playing && !native.waitingGap && !native.buffering && !native.ended) return
    if (native.playing || native.ended) starting = false
    let mappedIndex = cur.index
    if (native.sentenceId && ports.indexOf) {
      const found = ports.indexOf(cur.bookId, native.sentenceId)
      if (found < 0) return // 队列内旧句或非本书句子，忽略过期事件
      mappedIndex = found
    } else if (!ports.indexOf && native.sentenceIndex >= 0) {
      mappedIndex = native.sentenceIndex
    }
    const indexChanged = mappedIndex !== cur.index
    if (native.ended) {
      pendingRecording = null
      set({ playing: false, sounding: false, waiting: false, ...(indexChanged ? { index: mappedIndex } : {}) })
      if (indexChanged && !cur.one) ports.onSentence(cur.bookId, mappedIndex)
      return
    }
    const nextPlaying = native.playing || native.waitingGap || Boolean(native.buffering)
    if (native.playing && !native.buffering && !native.waitingGap && native.bookId === cur.bookId) recordingStarted()
    if (indexChanged || cur.playing !== nextPlaying || cur.waiting !== native.waitingGap || cur.sounding !== native.playing) {
      set({
        ...(indexChanged ? { index: mappedIndex } : {}),
        playing: nextPlaying,
        waiting: native.waitingGap,
        sounding: native.playing,
      })
      if (indexChanged && !cur.one) ports.onSentence(cur.bookId, mappedIndex)
    }
  })
  /** 放不出来，停下来说一声。浏览器不让出声的，再点一次就行；云端的录音是拿不到 */
  function broken(e?: unknown) {
    const isAway = !!playing && FROM_CLOUD.test(playing) && !(e instanceof DOMException && e.name === 'NotAllowedError')
    stop()
    ports.onError(isAway ? 'player.away' : 'player.blocked', e)
  }
  /** 声音真正开始或停止时才更新发音图标 */
  function audible(sounding: boolean) {
    if (get().sounding !== sounding) set({ sounding })
  }
  function hush() {
    pendingRecording = null
    audible(false)
    clearInterval(ticker)
    clearTimeout(timer)
    clearTimeout(soon)
    onTick = null
    piece = null
    ports.audio.pause()
  }
  function watch(f: () => void) {
    clearInterval(ticker)
    clearTimeout(soon)
    onTick = f
    ticker = setInterval(f, TICK)
  }
  const track = () => {
    const { bookId } = get()
    return bookId ? ports.track(bookId) : null
  }
  const span = (t: Track, i: number) => ({ from: t.starts[i] ?? 0, to: t.starts[i + 1] ?? t.duration })
  /** 读完这一句，接着读哪一句。录音里没有时间的跳过；正用朗读的那一章，一句句往下读 */
  function after(t: Track, index: number, step = 1): number {
    const unrecorded = !t.sound?.(index)
    for (let i = index + step; i >= 0 && i < t.count; i += step) {
      const sound = t.sound?.(i)
      if (sound?.timed || (unrecorded && !sound)) return i
    }
    return t.count
  }

  function playBook(bookId: string, at: number, { one = false, continuing = false, correction = false } = {}) {
    // 书架上的校对属于前台单句试听，不开启整书后台播放。
    if (!canPlay(bookId) && !(one && correction)) return
    const me = ++turn
    hush()
    starting = true
    restart = continuing ? paused : null
    paused = null
    const t = ports.track(bookId, correction)
    if (!t?.count) return stop()
    const asked = Math.max(0, Math.min(t.count - 1, at))
    const index = one ? asked : (t.from?.(asked) ?? asked)
    set((s) => ({ ...s, bookId, index, playing: true, one, ...REST, bar: (s.bar && s.bookId === bookId) || !one, clip: null }))
    if (!one) ports.onSentence(bookId, index)
    begin(t, index, me, correction)
  }
  function begin(t: Track, index: number, me: number, correction = false) {
    const sound = t.sound?.(index)
    if (!sound) return correction ? stop() : sayBook(t, index, me)
    const { bookId, one } = get()
    withUrl(sound.url, me, (url) =>
      url
        ? record(url, sound.from, me, sound)
        : fail('recording.missing', () => {
            if (bookId) playBook(bookId, index, { one, correction })
          }),
    )
  }
  /** 录音里没有的，念出来 */
  function sayBook(t: Track, index: number, me: number) {
    const { bookId, one } = get()
    const text = t.text(index)
    if (text === null) return whenLoaded(t, index, me)
    if (!bookId) return stop()
    say({ text, lang: t.lang, bookId, index }, one, me, {
      piece(p) {
        // 和上一句在同一个文件里，正好放到这里：不要停下来重新开始
        const flowing = p.url === playing && !ports.audio.ended() && Math.abs(ports.audio.time() - p.from) < FLOWING
        if (flowing && onTick) ports.audio.resume()
        else record(p.url, p.from, me)
        if (!one && !ports.options().loop) ports.ahead(bookId, index)
      },
      quiet: () => finished(me),
      stuck: (code) => fail(code, () => playBook(bookId, index, { one })),
    })
  }
  function fail(code: string | null, retry: () => void) {
    const { bookId, index, clip } = get()
    stop()
    if (!code) return
    const origin = context
    const stuckTurn = turn
    ports.onStuck(clip?.bookId ?? bookId ?? '', clip?.index ?? index, code, () => {
      if (origin === context && stuckTurn === turn) retry()
    })
  }
  function say(clip: Clip, alone: boolean, me: number, then: { piece(p: Piece): void; quiet(): void; stuck(code: string | null): void }) {
    const go = (found: Aloud) => {
      piece = null
      if (found === 'quiet') {
        ports.audio.pause()
        timer = setTimeout(() => me === turn && then.quiet(), QUIET)
      } else if ('error' in found) then.stuck(found.error)
      else {
        piece = found
        then.piece(found)
      }
    }
    const found = ports.aloud(clip, alone)
    if (!(found instanceof Promise)) return go(found)
    clearInterval(ticker)
    onTick = null
    ports.audio.pause()
    ports.audio.hold()
    set({ making: true, sounding: false })
    whenReady(found, me, (x) => {
      set({ making: false })
      go(x)
    })
  }
  /** 朗读、读章和取录音地址共用同一条等待规则。旧请求不会影响新播放。 */
  function whenReady<T>(result: Promise<T>, me: number, next: (value: T) => void) {
    void result.then(
      (value) => {
        if (me === turn) next(value)
      },
      (cause: unknown) => {
        if (me !== turn) return
        stop()
        ports.onError('player.away', cause)
      },
    )
  }
  function whenLoaded(t: Track, index: number, me: number) {
    ports.audio.hold()
    whenReady(t.load?.(index) ?? Promise.resolve(), me, () => {
      const now = track()
      if (now && now.text(index) !== null) sayBook(now, index, me)
      else stop()
    })
  }
  /** 录音已经在手上就马上播，不隔一拍：iPad 上隔了一拍，浏览器就不认这次点击了 */
  function withUrl(url: Sound['url'], me: number, then: (url: string | null) => void) {
    if (url === null || typeof url === 'string') then(url)
    else whenReady(url, me, then)
  }
  function reached(at: number): boolean {
    if (ports.audio.ended()) return true
    const left = ((at - END_MARGIN - ports.audio.time()) * 1000) / ports.options().rate
    if (left <= 0) return true
    // 每隔 TICK 看一次会停晚，倍速时更明显，下一句的头就漏出来了。最后这一点按剩下的时间定好。
    if (left < TICK) {
      clearTimeout(soon)
      soon = setTimeout(() => onTick?.(), Math.ceil(left))
    }
    return false
  }
  function playFrom(url: string, from: number, me: number, onTime: () => void, meta?: Parameters<AudioPlayer['play']>[3]) {
    playing = url
    const bookId = meta?.isClip ? get().clip?.bookId : get().bookId
    pendingRecording = bookId && meta?.category === 'recording' && meta.fileId ? { bookId, audioId: meta.fileId } : null
    ports.audio.play(url, from, ports.options().rate, meta).then(
      () => {
        if (me !== turn) return
        starting = false
        restart = null
        audible(true)
        // Android 原生 Media3 负责时间线推进、跟读停顿与单句结束，不再启动竞争性的 JS 轮询定时器
        if (!ports.audio.isNativeTimeline) {
          watch(onTime)
          recordingStarted()
        }
      },
      (e: unknown) => {
        if (me === turn) broken(e)
      },
    )
  }
  function record(url: string, from: number, me: number, sound?: Sound) {
    const point = restart
    const { index, one } = get()
    const segment = sound ?? piece
    if (point && point.index === index && (point.url === url || point.restored) && segment && point.at >= from && point.at < segment.to) from = point.at
    else restart = null
    const meta = {
      category: sound ? ('recording' as const) : ('ai' as const),
      fileId: segment?.fileId,
      version: segment?.version,
      playOnly: one,
      sentenceIndex: index,
      endAt: segment?.to,
    }
    playFrom(
      url,
      from,
      me,
      () => {
        const { waiting, aside, index } = get()
        const t = track()
        if (me !== turn || waiting || !t) return
        if (!aside) {
          const now = one ? segment : (piece ?? t.sound?.(index))
          if (now && reached(now.to)) finished(me)
          return
        }
        const next = after(t, index)
        const sound = t.sound?.(next)
        if (!sound || ports.audio.ended()) end()
        else if (reached(sound.from)) arrive(next)
      },
      meta,
    )
  }
  function arrive(index: number) {
    const { bookId, index: old } = get()
    set({ index, aside: false })
    if (bookId && index !== old) ports.onSentence(bookId, index)
  }
  /** 一句读完：停、重复、留出跟读的时间，或者接着读 */
  function finished(me: number) {
    const { one, index, bookId } = get()
    const t = track()
    if (one || !t || !bookId) return stop()
    const { loop, gap, rate } = ports.options()
    const said = piece
    const sound = said ? null : t.sound?.(index)
    const go = () => {
      const next = loop ? index : after(t, index)
      if (next >= t.count) return end()
      const then = t.sound?.(next)
      // 同一个文件接着放，不停下来重新开始
      if (!sound || !then || then.url !== playing) {
        arrive(next)
        return begin(ports.track(bookId) ?? t, next, me)
      }
      if (loop) ports.audio.seek(then.from)
      if (!loop && then.from - ports.audio.time() > ASIDE) set({ aside: true })
      else arrive(next)
      ports.audio.resume()
    }
    if (!gap) return go()
    set({ waiting: true })
    if (sound || said) ports.audio.pause()
    const { from, to } = said ?? sound ?? span(t, index)
    timer = setTimeout(
      () => {
        if (me !== turn) return
        set({ waiting: false })
        go()
      },
      ((to - from) * 1100) / rate + 500,
    )
  }
  /** 一本书念到头了：这次就听完了，播放条也收起来 */
  function end() {
    stop()
    paused = null
    if (reading === get().bookId) set({ bar: false })
    else forget()
  }
  /** 放下这本书。之后按耳机上的播放，不会又响起来 */
  const forget = () => {
    paused = null
    set({ bar: false, bookId: null })
  }
  function time(): number {
    const { index, playing: on, waiting, aside, making } = get()
    const t = track()
    if (!t) return 0
    const sound = t.sound?.(index)
    const from = t.starts[index] ?? 0
    const to = sound ? from + sound.to - sound.from : span(t, index).to
    if (!on && paused) return paused.time
    // 声音就绪前保留暂停位置，不能先退回句首再跳到实际播放位置。
    if (on && restart?.index === index) return restart.time
    if (on && starting && !waiting) return from
    if (!on || making || (sound && !onTick && !ports.audio.isNativeTimeline)) return from
    if (waiting) return to
    // 时间轴是按长短估计的，念的时候按念到这一句的几分之几来画
    if (piece) return from + (to - from) * Math.max(0, Math.min(1, (ports.audio.time() - piece.from) / Math.max(0.01, piece.to - piece.from)))
    const at = from + (sound ? ports.audio.time() - sound.from : 0)
    return aside ? at : Math.max(from, Math.min(to, at))
  }

  type Point = { time: number; url: string | null; at: number; index: number; restored?: boolean }
  let paused: Point | null = null
  let starting = false
  let restart: Point | null = null
  function remember() {
    const state = get()
    // Media3 直接上报位置，没有网页播放器的 onTick 轮询。
    const started = onTick || (ports.audio.isNativeTimeline && state.sounding)
    if (state.playing && !state.one && !state.clip) paused = restart ?? { time: time(), url: started ? playing : null, at: ports.audio.time(), index: state.index }
    starting = false
    restart = null
  }
  function stop() {
    remember()
    turn++
    hush()
    set({ playing: false, one: false, ...REST, clip: null })
  }

  /** 单独念一小段。正在听的书停下来，播放条还留着它 */
  function playClip(c: Clip) {
    remember()
    const me = ++turn
    hush()
    set({ playing: false, one: false, ...REST, clip: c })
    const end = () => me === turn && stop()
    const play = ({ url, from, to, fileId, version }: Piece) =>
      playFrom(url, from, me, () => reached(to) && end(), {
        category: sound ? 'recording' : 'ai',
        fileId,
        version,
        playOnly: true,
        isClip: true,
        sentenceId: `clip-${me}`,
        endAt: to,
      })
    const aloud = () =>
      say(c, true, me, {
        piece: play,
        quiet: end,
        stuck: (code) => fail(code, () => playClip(c)),
      })
    const sound = c.bookId !== undefined && c.index !== undefined ? ports.track(c.bookId)?.sound?.(c.index) : null
    if (!sound) return aloud()
    withUrl(sound.url, me, (url) => (url ? play({ ...sound, url }) : fail('recording.missing', () => playClip(c))))
  }

  /** 从第 from 句往前或往后走 delta 句，跳过没有时间的。到头了就停在头上 */
  function playBeside(bookId: string, from: number, delta: number) {
    const t = ports.track(bookId)
    if (!t) return
    let at = from
    for (let n = Math.abs(delta); n > 0; n--) {
      const next = after(t, at, Math.sign(delta))
      if (next >= t.count) break
      at = next
    }
    playBook(bookId, at)
  }

  return {
    ...store,
    /** 网页等 play() 成功，原生播放器等实际播放的回调。排队、缓冲和朗读都不算。 */
    onRecordingStarted(listener: (bookId: string, audioId: string) => void) {
      recordingListeners.add(listener)
      return () => void recordingListeners.delete(listener)
    },
    playBook,
    playBeside,
    checkpoint() {
      if (get().playing) stop()
      return paused && { index: paused.index, time: paused.time, at: paused.at }
    },
    restorePoint(bookId: string, point: Pick<Point, 'time' | 'index' | 'at'>) {
      if (get().playing || !ports.track(bookId)) return
      reading = bookId
      paused = { ...point, url: null, restored: true }
      set({ bookId, index: point.index, bar: true })
    },
    playClip,
    stop,
    /** 接着听停下来的那本书 */
    resume() {
      const { clip, playing, bookId, index } = get()
      if ((!clip || paused) && !playing && bookId) playBook(bookId, index, { continuing: true })
    },
    step(delta: number) {
      const { bookId, index } = get()
      if (bookId) playBeside(bookId, index, delta)
    },
    /** 播放条上的大按钮。正好在念一个词、一句话时，它停下，接着听播放条上的书 */
    toggle() {
      const { playing, bookId, index } = get()
      if (playing) stop()
      else if (bookId) playBook(bookId, index, { continuing: true })
    },
    /** 停在哪一句，由阅读画面告诉它。换了一本书，原来那本就听到这里 */
    place(bookId: string, index: number) {
      const switched = reading !== bookId
      reading = bookId
      if (switched) invalidate()
      if (paused && get().bookId === bookId) return
      paused = null
      if (!get().playing) set((s) => ({ ...s, bookId, index, bar: s.bar && s.bookId === bookId }))
    },
    /** 换速不重启，主动换声音才重放 */
    refresh({ restart = false } = {}) {
      const { playing: on, bookId, index, one } = get()
      ports.audio.setRate(ports.options().rate)
      if (on && bookId && restart) playBook(bookId, index, { one })
    },
    /** 听到一半，每句的时间变准了：声音不动，只改正现在读到哪一句 */
    follow() {
      const { playing: on, one, waiting, aside, index } = get()
      const t = track()
      if (!on || one || waiting || aside || piece || !onTick || !t?.sound) return
      const at = ports.audio.time()
      const now = t.sound(index)
      if (now?.timed && at >= now.from && at < now.to) return
      let found = -1
      for (let i = 0; i < t.count; i++) {
        const s = t.sound(i)
        if (s?.timed && s.from > at) break
        if (s?.timed) found = i
      }
      if (found >= 0) arrive(found)
    },
    /** 关掉播放条。这本书也放下，免得之后按耳机上的播放又响起来 */
    dismiss() {
      stop()
      forget()
      invalidate()
    },
    /** 后台播放开关关闭时，立即停止阅读外的整书播放并收起播放条 */
    enforceBackground() {
      const s = get()
      if (s.bookId && reading !== s.bookId && !(ports.allowOutside?.() ?? true)) {
        stop()
        forget()
        invalidate()
      }
    },
    /** 离开这本书的画面。keep 是开着后台播放：正在连续听的接着听，停着的也还能从播放条继续 */
    leave(bookId: string, keep: boolean) {
      if (reading === bookId) reading = null
      invalidate()
      const s = get()
      const mine = s.bookId === bookId
      const goesOn = mine && keep && s.bar
      if (s.playing && !mine) return
      // 只听一句、念一个词，不跟着出去
      if (s.clip || s.one || !goesOn) stop()
      if (mine && !goesOn) forget()
    },
    /** 现在读到第几秒 */
    time,
    pausedIndex: (id: string) => (get().bookId === id && paused ? get().index : -1),
  }
}
