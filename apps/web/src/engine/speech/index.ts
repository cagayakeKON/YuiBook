import { type Book, cleanup, dataStore, getData, ledger, loadAround, soundTable, useSettings } from '../../data/index.ts'
import { attempt } from '../../errors.ts'
import { keepStorage } from '../../platform/index.ts'
import { costOf, modelFor, SYSTEM_VOICE } from '../models.ts'
import { catalog, loadCatalog, openrouter, speak, spentOn } from '../openrouter/index.ts'
import type { Aloud, Clip, PlaybackState } from '../playback.ts'
import { createAhead, type Next } from './ahead.ts'
import { createAloud } from './aloud.ts'
import { type Aim, planSpeech, registerSpeech } from './chapter.ts'
import { isSilent, sentenceWanted, type Wanted, wordWanted } from './key.ts'
import { createSettler } from './settling.ts'
import { createSounds } from './sounds.ts'
import { press } from './worker.ts'

export { type Aim, readSpeechJob, type SpeechPlan, speechJob, spokenIn, startSpeech } from './chapter.ts'
export { sentencePrefix, type Wanted } from './key.ts'
export { MANNERS, type Manner, VOICES, voicesOf } from './voices.ts'

/** 说一声：存不下了，或者换成了系统的声音。画面那边来听 */
const listeners = new Set<(code: string) => void>()
export const onSpeechTrouble = (listener: (code: string) => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const tell = (code: string) => {
  for (const f of listeners) f(code)
}

const settle = createSettler({ ledger, table: soundTable, ask: spentOn })
/** 上次没有问完实际花了多少的，接着问 */
export const resumeSettling = (): void => void settle()

/** 用哪个朗读模型，和它的声音、价格。价格要取到列表才知道 */
export const speechModel = () => {
  const { id } = modelFor('speech')
  const listed = catalog.speech.getState().models.find((m) => m.id === id)
  return { id, voices: listed?.voices ?? [], price: listed?.price ?? null }
}
export const sounds = createSounds({
  table: soundTable,
  ledger,
  speak(ask, patient, running) {
    // 顺便取一次价格，用来先估多少钱
    void loadCatalog('speech')
    return speak(ask, patient, running)
  },
  press,
  model: speechModel,
  keep: keepStorage,
  onGuess: () => void settle(),
})
cleanup.onSpeechCleared(sounds.forget)

/** 打开应用时叫一次，要在 queue.start() 以前 */
export function startSpeechWork(): void {
  registerSpeech({ sounds, table: soundTable })
  resumeSettling()
}
/** 生成一章以前，先说清楚还差多少、多少钱 */
export async function planChapter(aim: Aim) {
  await loadCatalog('speech')
  return planSpeech(aim, soundTable, speechModel())
}
/** 念一小时大约多少美元。不知道是 null */
export async function hourCost(): Promise<number | null> {
  await loadCatalog('speech')
  const { id, price } = speechModel()
  return costOf('speech', id, price)?.dollars ?? null
}

/** 这本书用哪种声音 */
export const voiceOf = (book: Book): string => book.record.speech?.voice ?? useSettings.getState().voice
/** 单词一律用设置里的声音，几本书才能共用 */
export const wordOf = (clip: Clip): Wanted => wordWanted(clip, clip.voice ?? useSettings.getState().voice)
/** 书里的一句。还没有读进来、没有字的是 null */
export function sentenceOf(book: Book, index: number, voice: string = voiceOf(book)): Wanted | null {
  const s = book.sentences[index]
  return s && !isSilent(s.text) ? sentenceWanted(book, s, voice) : null
}
/** 一段要念的是什么：书里的一句，或者单词。没有字的是 null */
export function wantedOf(clip: Clip): Wanted | null {
  if (isSilent(clip.text)) return null
  const book = clip.index === undefined ? undefined : getData().library.book(clip.bookId)
  return (book && clip.index !== undefined && sentenceOf(book, clip.index)) || wordOf(clip)
}

const connection = openrouter.connection
const keyState = () => {
  const { state } = connection.getState()
  return state === 'loading' ? null : state === 'on'
}
const keyKnown = () =>
  new Promise<boolean>((done) => {
    const now = keyState()
    if (now !== null) return done(now)
    const stop = connection.subscribe(() => {
      const found = keyState()
      if (found === null) return
      stop()
      done(found)
    })
  })
export const bySystemVoice = (): boolean => modelFor('speech').id === SYSTEM_VOICE
/** 现在是不是用 AI 朗读：有密钥，也没有选系统的声音 */
export const speechIsOn = (): boolean => keyState() === true && !bySystemVoice()

/** 问用户要不要用 AI 朗读。弹窗在 features/player */
let asker: () => Promise<'ai' | 'system' | null> = async () => 'ai'
export const askWith = (ask: typeof asker): void => {
  asker = ask
}
/** 答应过的不再问 */
export const agree = async (): Promise<'ai' | 'system' | null> => (useSettings.getState().speechAgreed ? 'ai' : asker())

/** 原因变了才再说一次，不然每个单词都说一遍 */
let said = ''
const sayIt = createAloud({
  sounds: {
    ...sounds,
    async get(w) {
      const piece = await sounds.get(w)
      said = ''
      return piece
    },
  },
  wanted: wantedOf,
  bySystem: bySystemVoice,
  keyKnown,
  agree,
  onFallback(code) {
    if (code !== said) tell(code)
    said = code
  },
})

/** 念一段。收藏里的句子，那一章可能还没有读进来，读进来才知道书上的注音 */
export function aloud(clip: Clip, alone: boolean): Aloud | Promise<Aloud> {
  const chapter = clip.index === undefined ? undefined : getData().library.book(clip.bookId)?.chapterAt(clip.index)
  if (!clip.bookId || !chapter?.done || chapter.blocks) return sayIt(clip, alone)
  // 章节读不到时不能把句子当作单词，再用另一个缓存编号付费。
  return attempt(loadAround(clip.bookId, chapter.index), { area: 'speech', level: 'warning', code: 'storage.cache', visible: !alone }).then((read) => (read.ok ? sayIt(clip, alone) : alone ? 'system' : { error: 'storage.cache' }))
}

/** 连续播放会预读下一章，单独听一句或收藏时只保留当前章。 */
export function pinAudio(state: Pick<PlaybackState, 'bookId' | 'index' | 'playing' | 'one' | 'clips' | 'clip'>): () => void {
  const clip = state.clips?.[state.clip]
  const id = state.playing ? state.bookId : clip?.bookId
  const index = state.playing ? state.index : clip?.index
  if (!id || index === undefined) return () => undefined
  const book = getData().library.book(id)
  const chapter = book?.chapterAt(index)
  if (!chapter) return () => undefined
  const release = dataStore.pin(id, chapter.id)
  const next = state.playing && !state.one ? book?.chapters[chapter.index + 1] : undefined
  const ahead = next && dataStore.pin(id, next.id)
  return () => {
    release()
    ahead?.()
  }
}
/** 从第几句往后做。遇到录音就停 */
export const createAheadFor = (going: (bookId: string) => boolean) =>
  createAhead({
    sounds,
    going,
    allowed: () => speechIsOn() && useSettings.getState().speechAgreed,
    rate: () => useSettings.getState().rate,
    next(bookId, index): Next {
      const book = getData().library.book(bookId)
      const chapter = book?.chapterAt(index)
      if (!book || !chapter?.done || index >= book.sentences.length) return 'end'
      const { recording } = book
      if (recording && book.record.voice === 'recording' && recording.heard[chapter.index]) return 'end'
      const s = book.sentences[index]
      if (!s) return chapter.blocks ? 'end' : { wait: loadAround(bookId, chapter.index) }
      return { wanted: sentenceOf(book, index), seconds: book.lang.seconds(s.text) }
    },
  })

/** 移除了的书，朗读留着，但是手上的可以放掉。改了原文的，下次按新的文字念 */
dataStore.subscribe(({ records: { books } }, { records: { books: old } }) => {
  if (books === old) return
  for (const [id, b] of books) if (b.removedAt !== null && old.get(id)?.removedAt === null) sounds.forget(`s/${id}/`)
})
