import { createStore } from 'zustand/vanilla'
import { ASIDE } from '../data/queries/shelf.ts'
import type { AudioPlayer, SpeechError, SpeechEvents } from '../platform/index.ts'
import type { ShortText } from './speech/key.ts'

/** 一句的声音在哪个文件的哪一段 */
export interface Sound {
  /** Promise 是正在从本机取出来；null 找不到了，用朗读 */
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
/** system 用系统的声音；quiet 没有字，停一下就过去；error 念不了，null 是用户自己不念了 */
export type Aloud = Piece | 'system' | 'quiet' | { error: string | null }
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
export interface PlaybackOptions {
  rate: number
  loop: boolean
  gap: boolean
}
/** away 是录音还在云端，现在拿不到 */
export type PlaybackError = 'player.blocked' | 'player.noVoice' | 'player.away'
export interface PlaybackPorts {
  audio: AudioPlayer
  /** 开始读就返回 true；这台设备没有这种语言的声音，返回 false。实际开始出声时触发 onStart */
  speak(text: string, lang: string, rate: number, callbacks: SpeechEvents): boolean
  silence(): void
  track(bookId: string): Track | null
  options(): PlaybackOptions
  /** 是否允许在阅读画面之外继续或启动整书播放（后台播放策略） */
  allowOutside?: () => boolean
  /** 一句话估计要读多久，没有声音可用时照着这个时间往下走 */
  seconds(text: string, lang: string): number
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
  let onTick: (() => void) | null = null
  let spokenAt = 0
  /** 播放器里现在是哪个文件 */
  let playing: string | null = null
  /** 正在念的这一句。放录音、用系统的声音时是 null */
  let piece: Piece | null = null
  /** 这次一直用系统的声音 */
  let bySystem = false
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
      if (native.ended || native.error) stop()
      return
    }
    if (!cur.bookId || (native.bookId && native.bookId !== cur.bookId)) return
    if (native.error) {
      broken(new Error(native.error))
      return
    }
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
      set({ playing: false, sounding: false, waiting: false, ...(indexChanged ? { index: mappedIndex } : {}) })
      if (indexChanged && !cur.one) ports.onSentence(cur.bookId, mappedIndex)
      return
    }
    const nextPlaying = native.playing || native.waitingGap || Boolean(native.buffering)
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
  /** 系统朗读失败或被外部打断：退出出声状态；主动/外部取消不误报弹窗 */
  function speechFailed(error?: SpeechError) {
    const reason = error?.reason
    stop()
    if (reason === 'canceled' || reason === 'interrupted') return
    ports.onError(reason === 'voice-unavailable' || reason === 'language-unavailable' ? 'player.noVoice' : 'player.blocked', error?.cause)
  }

  /** 有没有出声变了才说一声，不然念每一句都要多通知几次 */
  function audible(sounding: boolean) {
    if (get().sounding !== sounding) set({ sounding })
  }
  function hush() {
    audible(false)
    clearInterval(ticker)
    clearTimeout(timer)
    onTick = null
    piece = null
    ports.silence()
    ports.audio.pause()
  }
  function watch(f: () => void) {
    clearInterval(ticker)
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

  function playBook(bookId: string, at: number, { one = false, system = false, continuing = false } = {}) {
    if (!canPlay(bookId)) return
    const me = ++turn
    hush()
    restart = continuing ? paused : null
    paused = null
    bySystem = system
    const t = ports.track(bookId)
    if (!t?.count) return
    const asked = Math.max(0, Math.min(t.count - 1, at))
    const index = one ? asked : (t.from?.(asked) ?? asked)
    set((s) => ({ ...s, bookId, index, playing: true, one, ...REST, bar: (s.bar && s.bookId === bookId) || !one, clip: null }))
    if (!one) ports.onSentence(bookId, index)
    begin(t, index, me)
  }
  function begin(t: Track, index: number, me: number) {
    const sound = t.sound?.(index)
    if (!sound) return sayBook(t, index, me)
    withUrl(sound.url, me, (url) => (url ? record(url, sound.from, me) : sayBook(t, index, me)))
  }
  /** 录音里没有的，念出来 */
  function sayBook(t: Track, index: number, me: number) {
    const { bookId, one } = get()
    const text = t.text(index)
    if (text === null) return whenLoaded(t, index, me)
    if (bySystem || !bookId) return read(t, index, me)
    say({ text, lang: t.lang, bookId, index }, one, me, {
      piece(p) {
        // 和上一句在同一个文件里，正好放到这里：不要停下来重新开始
        const flowing = p.url === playing && !ports.audio.ended() && Math.abs(ports.audio.time() - p.from) < FLOWING
        if (flowing && onTick) ports.audio.resume()
        else record(p.url, p.from, me)
        if (!one && !ports.options().loop) ports.ahead(bookId, index)
      },
      system: () => read(t, index, me),
      quiet: () => finished(me),
      stuck(code) {
        const origin = context
        stop()
        const stuckTurn = turn
        if (code)
          ports.onStuck(bookId, index, code, () => {
            if (origin !== context || stuckTurn !== turn || !canPlay(bookId)) return
            playBook(bookId, index, { system: true })
          })
      },
    })
  }
  /** 去要一句的声音，拿到以后按是哪一种来放 */
  function say(clip: Clip, alone: boolean, me: number, then: { piece(p: Piece): void; system(): void; quiet(): void; stuck(code: string | null): void }) {
    const go = (found: Aloud) => {
      piece = null
      if (found === 'system') {
        clearInterval(ticker)
        onTick = null
        ports.audio.pause()
        then.system()
      } else if (found === 'quiet') {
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
  const reached = (at: number) => ports.audio.ended() || ports.audio.time() >= at - END_MARGIN
  function playFrom(url: string, from: number, me: number, onTime: () => void, meta?: Parameters<AudioPlayer['play']>[3]) {
    playing = url
    ports.audio.play(url, from, ports.options().rate, meta).then(
      () => {
        if (me !== turn) return
        audible(true)
        // Android 原生 Media3 负责时间线推进、跟读停顿与单句结束，不再启动竞争性的 JS 轮询定时器
        if (!ports.audio.isNativeTimeline) watch(onTime)
      },
      (e: unknown) => {
        if (me === turn) broken(e)
      },
    )
  }
  function record(url: string, from: number, me: number) {
    const point = restart
    restart = null
    const { index, one } = get()
    const segment = piece ?? track()?.sound?.(index)
    if (point && point.index === index && point.url === url && segment && point.at >= from && point.at < segment.to) from = point.at
    const meta = {
      category: piece ? ('ai' as const) : ('recording' as const),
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
          const now = piece ?? t.sound?.(index)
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
  function read(t: Track, index: number, me: number) {
    const text = t.text(index) ?? ''
    const expected = (ports.seconds(text, t.lang) * 1000) / ports.options().rate
    spokenAt = Date.now()
    const done = () => me === turn && finished(me)
    // 有的浏览器会马上说“读完了”，这时按估计的时间等一等；仅在真正开始出声时标成 sounding
    const spoken = ports.speak(text, t.lang, ports.options().rate, {
      onStart() {
        if (me !== turn) return
        spokenAt = Date.now()
        audible(true)
      },
      onEnd() {
        if (me !== turn) return
        audible(false)
        const took = Date.now() - spokenAt
        timer = setTimeout(done, took < expected * 0.4 ? expected - took : 120)
      },
      onError(error) {
        if (me !== turn) return
        speechFailed(error)
      },
    })
    if (!spoken) timer = setTimeout(done, expected)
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
    if (!on || making || (sound && !onTick)) return from
    if (waiting) return to
    // 时间轴是按长短估计的，念的时候按念到这一句的几分之几来画
    if (piece) return from + (to - from) * Math.max(0, Math.min(1, (ports.audio.time() - piece.from) / Math.max(0.01, piece.to - piece.from)))
    const at = from + (sound ? ports.audio.time() - sound.from : ((Date.now() - spokenAt) / 1000) * ports.options().rate)
    return aside ? at : Math.max(from, Math.min(to, at))
  }

  type Point = { time: number; url: string | null; at: number; index: number }
  let paused: Point | null = null
  let restart: Point | null = null
  function remember() {
    const state = get()
    if (state.playing && !state.one && !state.clip) paused = { time: time(), url: onTick ? playing : null, at: ports.audio.time(), index: state.index }
    restart = null
  }
  function stop() {
    remember()
    turn++
    hush()
    bySystem = false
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
        category: 'ai',
        fileId,
        version,
        playOnly: true,
        isClip: true,
        endAt: to,
      })
    const aloud = () =>
      say(c, true, me, {
        piece: play,
        system() {
          const spoken = ports.speak(c.text, c.lang, ports.options().rate, {
            onStart() {
              if (me !== turn) return
              audible(true)
            },
            onEnd: end,
            onError(error) {
              if (me !== turn) return
              speechFailed(error)
            },
          })
          if (!spoken) {
            stop()
            ports.onError('player.noVoice')
          }
        },
        quiet: end,
        stuck: stop,
      })
    const sound = c.bookId !== undefined && c.index !== undefined ? ports.track(c.bookId)?.sound?.(c.index) : null
    if (!sound) return aloud()
    withUrl(sound.url, me, (url) => (url ? play({ url, from: sound.from, to: sound.to }) : aloud()))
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
    playBook,
    playBeside,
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
    /** 换了速度、换了声音：放文件的直接变，系统的声音要从这一句重新开始 */
    refresh({ restart = false } = {}) {
      const { playing: on, bookId, index, one } = get()
      ports.audio.setRate(ports.options().rate)
      if (on && bookId && (restart || (!piece && !get().making && !track()?.sound?.(index)))) playBook(bookId, index, { one, system: bySystem })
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
