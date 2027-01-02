import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { type Book, bodyOf, contentStore, dataStore, getData, loadAround, openBook, playableFrom, positionOf, run, setProgress, setSettings, timelineOf, useBackgroundPlayback, useSettings, usesRecording } from '../../data/index.ts'
import { useCloud } from '../../data/sync/index.ts'
import { type Clip, createPlayback, type PlaybackError, type PlaybackState, type Sound } from '../../engine/playback.ts'
import { aloud, createAheadFor, pinAudio, sounds, wantedOf } from '../../engine/speech/index.ts'
import { background, fallback } from '../../errors.ts'
import { bindMediaSession, deviceKind } from '../../platform/index.ts'
import { createPlatformAudio, syncNativePlaybackOptions, syncPendingNativeProgress } from './nativeAudio.ts'
import { createRecordingUrls } from './recordings.ts'

export { syncPendingNativeProgress }

/** 录音的地址。从本机取要一点时间，所以打开书时先取好 */
function activeRecording(): string | undefined {
  const { clip, playing, bookId } = player.getState()
  const id = clip?.bookId ?? (playing ? bookId : null)
  const audio = id && getData().library.book(id)?.recording?.audio
  return audio ? `${id}/${audio.id}` : undefined
}
const urls = createRecordingUrls(activeRecording)
function recordingUrl(book: Book, correction = false): Sound['url'] {
  const audio = book.recording?.audio
  if (!audio || (!correction && !usesRecording(book))) return null
  const key = `${book.id}/${audio.id}`
  return urls.get(key, () => contentStore.audioUrl({ id: book.id, sample: book.record.sample }, audio.file, urls.localUrl))
}
/** 录音下载好了，或者刚刚才在云端找到：下次重新取地址。正在播放的不换 */
useCloud.subscribe(({ books }, old) => {
  if (books === old.books) return
  urls.refresh()
})
/** 打开书时叫一次，备到读到的那一句，点播放时就不用等 */
export const prepareAudio = (book: Book): void =>
  void background(
    async () => {
      const url = await recordingUrl(book)
      const { playing, making, clip } = player.getState()
      if (url && !playing && !making && !clip) audio.prepare?.(url, book.recording?.starts[Math.max(0, positionOf(getData(), book))])
    },
    { area: 'player', code: 'storage.read', level: 'warning', recovering: true },
  )

const errors = new Set<(code: PlaybackError, cause?: unknown) => void>()
export const onPlaybackError = (listener: (code: PlaybackError, cause?: unknown) => void): (() => void) => {
  errors.add(listener)
  return () => void errors.delete(listener)
}

/** 连续播放时念不了，停在哪一句，为什么 */
export interface Stuck {
  code: string
  goOn?(): void
}
const stuck = new Set<(it: Stuck) => void>()
export const onStuck = (listener: (it: Stuck) => void): (() => void) => {
  stuck.add(listener)
  return () => void stuck.delete(listener)
}
export function reportStuck(it: Stuck) {
  for (const f of stuck) f(it)
}
const contextListeners = new Set<() => void>()
export const onPlaybackContext = (listener: () => void): (() => void) => {
  contextListeners.add(listener)
  return () => void contextListeners.delete(listener)
}

const audio = createPlatformAudio(() => player.getState().bookId, urls.blob, urls.online)
/** 点了按钮、声音还要等一会儿才有的，在点的那一下先叫它，不然 iPad 不让出声 */
export const holdAudio = (): void => audio.hold()
/** 还在连续播放这本书，才往后做 */
const ahead = createAheadFor((bookId) => isPlaying(bookId) && !player.getState().one)

export const player = createPlayback({
  audio,
  track(bookId, correction = false) {
    const book = getData().library.book(bookId)
    if (!book) return null
    const url = recordingUrl(book, correction)
    const r = book.recording
    return {
      lang: book.lang.code,
      count: book.sentences.length,
      text: (i) => book.sentences[i]?.text ?? null,
      load: (i) => loadAround(bookId, book.chapterAt(i)?.index ?? 0),
      ...timelineOf(book),
      from: (i) => playableFrom(book, i),
      ...(r && (correction || usesRecording(book))
        ? {
            sound: (i: number): Sound | null => (correction || r.heard[book.chapterAt(i)?.index ?? -1] ? { url, from: r.starts[i] ?? 0, to: r.stops[i] ?? r.duration, timed: r.timed[i] ?? false, fileId: r.audio.id, version: r.audio.file } : null),
          }
        : {}),
    }
  },
  options: () => useSettings.getState(),
  allowOutside: () => useBackgroundPlayback.getState().on,
  aloud,
  ahead,
  onSentence(bookId, index) {
    const sentenceId = getData().library.book(bookId)?.ids[index]
    if (sentenceId) run(setProgress({ bookId, sentenceId, on: deviceKind() }))
  },
  indexOf(bookId, sentenceId) {
    return getData().library.book(bookId)?.indexOf(sentenceId) ?? -1
  },
  onError(code, cause) {
    for (const f of errors) f(code, cause)
  },
  onStuck(_bookId, _index, code, goOn) {
    reportStuck({ code, goOn })
  },
  onContextChange() {
    for (const f of contextListeners) f()
  },
})
useBackgroundPlayback.subscribe((now, old) => {
  if (old.on && !now.on) player.enforceBackground()
})
let release = pinAudio(player.getState())
player.subscribe((now, old) => {
  if (now.bookId === old.bookId && now.index === old.index && now.playing === old.playing && now.one === old.one && now.clip === old.clip) return
  urls.expire()
  release()
  release = pinAudio(now)
})
// 正在听的书对齐好了一章，马上跟上
dataStore.subscribe(({ library }, { library: old }) => {
  if (library !== old)
    urls.prune((key) => {
      const at = key.lastIndexOf('/')
      const book = library.book(key.slice(0, at))
      return !book || book.record.removedAt !== null || book.recording?.audio?.id !== key.slice(at + 1)
    })
  const { bookId, playing } = player.getState()
  if (playing && bookId && library.book(bookId)?.recording !== old.book(bookId)?.recording) player.follow()
})
bindMediaSession({ play: player.resume, pause: player.stop, previous: () => player.step(-1), next: () => player.step(1) })

export const usePlayer = <T>(select: (s: PlaybackState) => T): T => useStore(player, useShallow(select))
/** 这本书是不是正在播放 */
export const useIsPlaying = (bookId: string): boolean => usePlayer((s) => s.playing && s.bookId === bookId)
export const isPlaying = (bookId: string): boolean => {
  const s = player.getState()
  return s.playing && s.bookId === bookId
}

/** 从停下来的地方接着听；正在听就停下。后台播放关闭时不允许在阅读画面外启动整书播放 */
export function listen(book: Book, position: number): void {
  if (isPlaying(book.id)) {
    player.stop()
    return
  }
  if (!useBackgroundPlayback.getState().on) return
  run(openBook({ bookId: book.id }))
  if (player.pausedIndex(book.id) >= 0) {
    player.resume()
    return
  }
  player.playBook(book.id, position < 0 ? bodyOf(book).from : position)
}

/** 书里的一句 → 可以单独播放的一段 */
/** 那一章没有读进来时，用收藏里存的那句话 */
export const clipOf = (book: Book, index: number, text = ''): Clip => ({ bookId: book.id, index, text: book.sentences[index]?.text ?? text, lang: book.lang.code })
/** 单独念一小段，念完就停 */
export const playClip = (clip: Clip): void => player.playClip(clip)
const same = (a: Clip | null, b: Clip): boolean => !!a && a.text === b.text && a.lang === b.lang && (a.reading ?? '') === (b.reading ?? '') && a.bookId === b.bookId && a.index === b.index && (a.voice ?? '') === (b.voice ?? '')
/** 点了这一段，声音还没有拿到 */
export const useIsMaking = (clip: Clip): boolean => usePlayer((s) => s.making && same(s.clip, clip))
/** 这一段真的在出声。还在生成、停下了、没有念成，都不算 */
export const useIsSounding = (clip: Clip): boolean => usePlayer((s) => s.sounding && same(s.clip, clip))

/** 用朗读念的，而且存着：可以重新念 */
export async function canRedo(clip: Clip): Promise<boolean> {
  const book = getData().library.book(clip.bookId)
  if (book && clip.index !== undefined && usesRecording(book) && book.recording?.heard[book.chapterAt(clip.index)?.index ?? -1]) return false
  const wanted = wantedOf(clip)
  return wanted !== null && fallback(() => sounds.has(wanted), false, { area: 'player', level: 'warning', code: 'storage.cache' })
}
/** 再念一次，好了马上放。返回换回原来那一份的函数 */
export async function redo(clip: Clip): Promise<() => void | Promise<void>> {
  const wanted = wantedOf(clip)
  if (!wanted) return () => undefined
  player.stop()
  holdAudio()
  const back = await sounds.redo(wanted)
  playClip(clip)
  return () => {
    player.stop()
    return back()
  }
}

export function setRate(rate: number) {
  setSettings({ rate })
  player.refresh()
}
/** 单句循环和跟读只能开一个 */
export const setLoop = (loop: boolean): void => {
  setSettings(loop ? { loop, gap: false } : { loop })
  syncNativePlaybackOptions(loop, loop ? false : useSettings.getState().gap)
}
export const setGap = (gap: boolean): void => {
  setSettings(gap ? { gap, loop: false } : { gap })
  syncNativePlaybackOptions(gap ? false : useSettings.getState().loop, gap)
}
