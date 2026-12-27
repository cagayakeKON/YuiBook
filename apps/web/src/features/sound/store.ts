import { useEffect } from 'react'
import { create } from 'zustand'
import { type Book, getData, type Undo } from '../../data/index.ts'
import { attachRecording, compareLyrics, type LyricReport } from '../../engine/align/index.ts'
import { fallback, handleFailure } from '../../errors.ts'
import { audioDuration, shortOf } from '../../platform/index.ts'
import { isPlaying, player, prepareAudio } from '../player/index.ts'

/** 从全局配录音窗口回到仍在阅读的同一本书；切书后不沿用请求。 */
const correction = create<{ bookId: string; index: number } | null>(() => null)
export const requestCorrection = (bookId: string, index: number): void => correction.setState({ bookId, index }, true)
export function useCorrectionRequest(bookId: string, correct: (open: boolean, index: number) => void): void {
  useEffect(
    () =>
      correction.subscribe((request) => {
        if (request?.bookId === bookId) correct(true, request.index)
      }),
    [bookId, correct],
  )
}

type Message = { code: 'badAudio' | 'preparing' | 'storage' } | { code: 'space'; size: number }
interface RecordingForm {
  open: boolean
  bookId: string | null
  /** 正在读录音有多长，正在比歌词，正在存 */
  step: 'idle' | 'reading' | 'checking' | 'saving'
  sound: { file: File; duration: number } | null
  lyrics: File | null
  report: LyricReport | null
  message: Message | null
}
const EMPTY = { step: 'idle', sound: null, lyrics: null, report: null, message: null } as const
export const useRecordingForm = create<RecordingForm>(() => ({ open: false, bookId: null, ...EMPTY }))
const { getState: get, setState: set } = useRecordingForm

/** 又选了别的文件时，前一个做完了也不要。录音和歌词分开数：录音还在打开时就选了歌词，录音不能丢 */
let turn = 0
let picking = 0
const bookNow = (): Book | undefined => getData().library.book(get().bookId)
export const isPrepared = (book: Book): boolean => book.chapters.every((c) => c.done)

const isLyrics = (file: File) => /\.(lrc|txt)$/i.test(file.name)
export const isSound = (file: File): boolean => file.type.startsWith('audio/') || /\.(mp3|m4a|m4b|aac|ogg|opus|wav|flac|lrc)$/i.test(file.name)

export function openRecording(bookId: string, files: readonly File[] = []): void {
  turn++
  picking++
  set({ open: true, bookId, ...EMPTY })
  const lyrics = files.find(isLyrics)
  const sound = files.find((f) => !isLyrics(f))
  if (lyrics) set({ lyrics })
  if (sound) void chooseSound(sound)
  else if (lyrics) void compare()
}
export function closeRecording(): void {
  if (get().step === 'saving') return
  turn++
  picking++
  set({ open: false })
}

export async function chooseSound(file: File): Promise<void> {
  const mine = ++picking
  turn++
  set({ step: 'reading', message: null, report: null })
  const duration = await audioDuration(file)
  if (mine !== picking) return
  if (duration === null) return set({ step: 'idle', message: { code: 'badAudio' } })
  set({ step: 'idle', sound: { file, duration } })
  await compare()
}
export async function chooseLyrics(lyrics: File): Promise<void> {
  set({ lyrics, report: null })
  if (get().step === 'reading') return
  await compare()
}
export function clearLyrics(): void {
  turn++
  set({ step: 'idle', lyrics: null, report: null, message: null })
}

/** 歌词和原文比一遍。换了录音也要重新比，因为长短不一样 */
export async function compare(): Promise<void> {
  const { lyrics, sound } = get()
  const book = bookNow()
  if (!lyrics || !book) return
  const mine = ++turn
  set({ report: null, message: null })
  // 书还在后台一章一章地做，没有做完的原文没法比
  if (!isPrepared(book)) return set({ step: 'idle', message: { code: 'preparing' } })
  set({ step: 'checking' })
  const report = await fallback(() => compareLyrics(book, lyrics, sound?.duration ?? book.recording?.duration ?? null), null, { area: 'align', code: 'storage.read', level: 'error', visible: true })
  if (mine === turn) set(report ? { step: 'idle', report } : { step: 'idle', message: { code: 'storage' } })
}

/** 配上。成了就返回撤销它的函数 */
export async function confirmRecording(): Promise<Undo | null> {
  const { sound, lyrics, report, step } = get()
  const book = bookNow()
  const found = report?.ok
  if (step !== 'idle' || !book || (lyrics && !found) || !(sound || (lyrics && book.recording))) return null
  set({ step: 'saving', message: null })
  const fail = (message: Message) => {
    set({ step: 'idle', message })
    return null
  }
  try {
    const short = sound ? await shortOf(sound.file.size * 1.05) : 0
    if (short > 0) return fail({ code: 'space', size: Math.ceil(short / 1e6) })
    if (isPlaying(book.id)) player.stop()
    const undo = await attachRecording({ book, sound, lyrics: lyrics && found ? { file: lyrics, found } : null })
    const now = bookNow()
    if (now) prepareAudio(now)
    set({ open: false, ...EMPTY })
    return undo
  } catch (error) {
    if (error instanceof Error && error.message === 'storage.unsaved') {
      // 录音文件已经保存，记录还在等待重试。统一弹窗处理，避免再次提交同一个文件。
      set({ open: false, ...EMPTY })
      return null
    }
    handleFailure(error, { area: 'align', level: 'error', code: 'storage.write', visible: true })
    return fail({ code: 'storage' })
  }
}
