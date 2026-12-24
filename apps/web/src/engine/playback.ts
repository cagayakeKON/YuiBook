import { createStore } from 'zustand/vanilla'
import { ASIDE } from '../data/queries/shelf.ts'
import type { AudioPlayer } from '../platform/index.ts'
import type { ShortText } from './speech/key.ts'

/** 一句的声音在哪个文件的哪一段 */
export interface Sound {
  /** Promise 是正在从本机取出来；null 找不到了，用朗读 */
  url: string | null | Promise<string | null>
  from: number
  to: number
  /** 时间是真的，不是估计的。连续播放时跳过估计的 */
  timed: boolean
}
/** 念好的一段：在哪个文件的第几秒到第几秒 */
export interface Piece {
  url: string
  from: number
  to: number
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
/** 单独播放的一句：听原句、念单词、连续播放收藏 */
export interface Clip extends ShortText {
  /** 试听声音时，指定用哪一种 */
  voice?: string
  /** 试听按钮的标记，同一声音可以是默认项或指定项。 */
  sampleId?: string
  bookId?: string
  index?: number
}
type ClipKind = 'list' | 'sample' | 'single'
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
  /** 连续听过这本书，离开阅读以后播放条还在 */
  bar: boolean
  clips: Clip[] | null
  clip: number
  clipKind: ClipKind | null
  clipPaused: boolean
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
  /** 开始读就返回 true；这台设备没有这种语言的声音，返回 false */
  speak(text: string, lang: string, rate: number, onEnd: () => void): boolean
  silence(): void
  track(bookId: string): Track | null
  options(): PlaybackOptions
  /** 一句话估计要读多久，没有声音可用时照着这个时间往下走 */
  seconds(text: string, lang: string): number
  /** 念一句。已经在手上的马上给，要等的给 Promise。alone：只听这一句，不是一句接一句 */
  aloud(clip: Clip, alone: boolean): Aloud | Promise<Aloud>
  /** 正在念这一句，后面的可以先做好 */
  ahead(bookId: string, index: number): void
  onSentence(bookId: string, index: number): void
  onError(code: PlaybackError, cause?: unknown): void
  /** 连续播放时，这一句念不了，停下来了 */
  onStuck(bookId: string, index: number, code: string): void
}

const TICK = 60
const END_MARGIN = 0.03
const BETWEEN_CLIPS = 450
/** 没有字的句子停这么久 */
const QUIET = 700
/** 两句在同一个文件里挨着，差这么多秒以内就不用停下来 */
const FLOWING = 0.3
const REST = { waiting: false, aside: false, making: false } as const
const idle: PlaybackState = { bookId: null, index: 0, playing: false, one: false, ...REST, bar: false, clips: null, clip: 0, clipKind: null, clipPaused: false }

export type Playback = ReturnType<typeof createPlayback>
export function createPlayback(ports: PlaybackPorts) {
  const store = createStore<PlaybackState>(() => idle)
  const { getState: get, setState: set } = store
  /** 每次开始都换一个号，旧的回调看到号不对就什么也不做 */
  let turn = 0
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
  // 队列只属于这次播放。临时试听借用音频设备，不覆盖原列表与句内位置。
  let parked: { clips: Clip[]; clip: number; offset: number } | null = null
  let clipFrom: number | null = null
  let offset = 0
  ports.audio.onTime(() => onTick?.())
  // 没有在放时出的错（例如换文件时），放的那一步自己会说
  ports.audio.onBroken((cause) => onTick && broken(cause))
  /** 放不出来，停下来说一声。浏览器不让出声的，再点一次就行；云端的录音是拿不到 */
  function broken(e?: unknown) {
    const isAway = playing?.startsWith('/api/') && !(e instanceof DOMException && e.name === 'NotAllowedError')
    stop()
    ports.onError(isAway ? 'player.away' : 'player.blocked', e)
  }

  function hush() {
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

  function playBook(bookId: string, at: number, { one = false, system = false } = {}) {
    const me = ++turn
    hush()
    parked = null
    bySystem = system
    const t = ports.track(bookId)
    if (!t?.count) return
    const asked = Math.max(0, Math.min(t.count - 1, at))
    const index = one ? asked : (t.from?.(asked) ?? asked)
    set((s) => ({ ...s, bookId, index, playing: true, one, ...REST, bar: s.bar || !one, clips: null, clipKind: null, clipPaused: false }))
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
        stop()
        if (code) ports.onStuck(bookId, index, code)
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
    set({ making: true })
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
  function playFrom(url: string, from: number, me: number, onTime: () => void) {
    playing = url
    ports.audio.play(url, from, ports.options().rate).then(
      () => me === turn && watch(onTime),
      (e: unknown) => {
        if (me === turn) broken(e)
      },
    )
  }
  function record(url: string, from: number, me: number) {
    playFrom(url, from, me, () => {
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
      if (!sound || ports.audio.ended()) stop()
      else if (reached(sound.from)) arrive(next)
    })
  }
  function read(t: Track, index: number, me: number) {
    const text = t.text(index) ?? ''
    const expected = (ports.seconds(text, t.lang) * 1000) / ports.options().rate
    spokenAt = Date.now()
    const done = () => me === turn && finished(me)
    // 有的浏览器会马上说“读完了”，这时按估计的时间等一等
    const spoken = ports.speak(text, t.lang, ports.options().rate, () => {
      if (me !== turn) return
      const took = Date.now() - spokenAt
      timer = setTimeout(done, took < expected * 0.4 ? expected - took : 120)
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
      if (next >= t.count) return stop()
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
  function stop() {
    turn++
    hush()
    bySystem = false
    clipFrom = null
    if (parked) {
      const saved = parked
      parked = null
      offset = saved.offset
      set({ playing: false, one: false, ...REST, clips: saved.clips, clip: saved.clip, clipKind: 'list', clipPaused: true })
    } else set({ playing: false, one: false, ...REST, clips: null, clipKind: null, clipPaused: false })
  }

  function pause() {
    const s = get()
    if (s.clipKind !== 'list') return stop()
    if (s.clipPaused) return
    if (clipFrom !== null && onTick) offset = Math.max(0, ports.audio.time() - clipFrom)
    turn++
    hush()
    clipFrom = null
    set({ ...REST, clipPaused: true })
  }

  function playClips(clips: Clip[], n = 0, kind: ClipKind = clips.length > 1 ? 'list' : 'single') {
    if (!clips.length) return
    const old = get()
    if (kind === 'list') parked = null
    else if (old.clips && old.clipKind === 'list') {
      pause()
      parked = { clips: old.clips, clip: old.clip, offset }
    }
    turn++
    hush()
    offset = 0
    set({ playing: false, one: false, ...REST, clips, clip: n, clipKind: kind, clipPaused: false })
    clip()
  }
  function clip() {
    const me = ++turn
    hush()
    const { clips, clip: n } = get()
    clipFrom = null
    const c = clips?.[n]
    if (!clips || !c) return stop()
    const end = () => {
      if (me !== turn) return
      hush()
      if (n + 1 >= clips.length) return stop()
      offset = 0
      clipFrom = null
      set({ clip: n + 1 })
      timer = setTimeout(clip, BETWEEN_CLIPS)
    }
    const play = ({ url, from, to }: Piece) => {
      clipFrom = from
      const at = from + offset
      playFrom(url, at < to ? at : from, me, () => me === turn && reached(to) && end())
    }
    const aloud = () =>
      say(c, true, me, {
        piece: play,
        system() {
          if (ports.speak(c.text, c.lang, ports.options().rate, end)) return
          stop()
          ports.onError('player.noVoice')
        },
        quiet: end,
        stuck: stop,
      })
    set({ making: false, clipPaused: false })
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
    playClips,
    pause,
    stop,
    resume() {
      const s = get()
      if (s.clips && s.clipPaused) clip()
      else if (!s.clips && !s.playing && s.bookId) playBook(s.bookId, s.index)
    },
    step(delta: number) {
      const { clips, clip: n, bookId, index } = get()
      if (clips) {
        offset = 0
        set({ clip: Math.max(0, Math.min(clips.length - 1, n + delta)) })
        clip()
      } else if (bookId) playBeside(bookId, index, delta)
    },
    /** 播放条上的大按钮 */
    toggle() {
      const { clips, playing, bookId, index } = get()
      if (clips && get().clipPaused) clip()
      else if (clips || playing) pause()
      else if (bookId) playBook(bookId, index)
    },
    /** 停在哪一句，由阅读画面告诉它 */
    place(bookId: string, index: number) {
      if (!get().playing) set({ bookId, index })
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
    /** 关掉播放条 */
    dismiss() {
      parked = null
      stop()
      set({ bar: false })
    },
    /** 现在读到第几秒 */
    time(): number {
      const { index, playing: on, waiting, aside, making } = get()
      const t = track()
      if (!t) return 0
      const sound = t.sound?.(index)
      const from = t.starts[index] ?? 0
      const to = sound ? from + sound.to - sound.from : span(t, index).to
      if (!on || making) return from
      if (waiting) return to
      // 时间轴是按长短估计的，念的时候按念到这一句的几分之几来画
      if (piece) return from + (to - from) * Math.max(0, Math.min(1, (ports.audio.time() - piece.from) / Math.max(0.01, piece.to - piece.from)))
      const at = from + (sound ? ports.audio.time() - sound.from : ((Date.now() - spokenAt) / 1000) * ports.options().rate)
      return aside ? at : Math.max(from, Math.min(to, at))
    },
  }
}
