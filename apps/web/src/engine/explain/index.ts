import { detectLanguage } from '@yuibook/languages'
import type { LookupResult } from '@yuibook/shared'
import { fingerprint, hasSource, sourceKey } from '@yuibook/shared'
import { askKey, type Book, cardOf, carried, cleanablePictures, cloud, contentStore, dataStore, explainKey, explainPrefix, explainTable, fillFavorites, getData, imageKey, ledger, nativeLang, nativeOf, type Place, type ResultView, run, type Sentence, showExplains, useSettings } from '../../data/index.ts'
import { fallback } from '../../errors.ts'
import { keepStorage } from '../../platform/index.ts'
import { MODELS, modelFor } from '../models.ts'
import { catalog, chat, loadCatalog, openrouter } from '../openrouter/index.ts'
import { resumeSettling } from '../speech/index.ts'
import { wordFacts } from '../text/facts.ts'
import { type Answerer, createAnswerer } from './answers.ts'
import { createAsk, type TextModel } from './ask.ts'
import { costPerLetter, registerExplain } from './chapter.ts'
import { createNames } from './names.ts'
import { jobIn, wholeText } from './near.ts'
import { PROMPT } from './prompt.ts'
import { createExplainer, type Prepare } from './sentences.ts'
import { createTrier } from './trial.ts'

export type { Answering, Got } from './answers.ts'
export { type ExplainAim, type ExplainPlan, explainedIn, explainJob, hurry, planExplain, priceOf, readExplainJob, type Speed, secondsFor, startExplain } from './chapter.ts'
export type { Asking } from './sentences.ts'

/** 列表取不到也照样问，最多等这么久 */
const PATIENCE = 2_500
/** 用哪个文本模型，它会什么、多少钱。推荐的几个，取不到列表也知道大概 */
export async function textModel(): Promise<TextModel> {
  await Promise.race([loadCatalog('text'), new Promise((go) => setTimeout(go, PATIENCE))])
  const { id } = modelFor('text')
  const listed = catalog.text.getState().models.find((m) => m.id === id)
  const known = MODELS.text.suggested.find((m) => m.id === id)
  return { id, least: listed ? listed.least : known ? 'low' : null, capped: listed?.capped ?? !!known, sees: listed?.sees ?? !!known, flex: !!known?.flex, price: listed?.price ?? null }
}
export const ask = createAsk({ chat, ledger, model: textModel, onGuess: resumeSettling })
export const names = createNames(ask)
const trier = createTrier(ask)
/** 选模型时试一句 */
export const { trials } = trier
export const trySentence = trier.run
/** 大约每个字多少美元，按原价算，不知道是 null。flex 是能不能省一半 */
export async function explainCost(): Promise<{ letter: number | null; flex: boolean }> {
  const [rows, model] = await Promise.all([fallback(() => explainTable.recent(300), [], { area: 'explain', level: 'warning', code: 'storage.read' }), textModel()])
  return { letter: costPerLetter(rows, model), flex: model.flex }
}

const explainer = createExplainer({
  table: explainTable,
  ask,
  keep: keepStorage,
  shown: showExplains,
  hold: (row) => dataStore.applyExplains({ put: [row], gone: [] }),
})
/** 正在做的、没有做成的，画面从这里看 */
export const { asking } = explainer
export const keyFor = (book: Book, s: Pick<Sentence, 'id' | 'text' | 'tokenHash'>): string => explainKey(book.id, book.record.explainLang, s)
/** 有没有连上 AI。刚打开、还不知道的是 null */
export const isConnected = (): boolean | null => {
  const { state } = openrouter.connection.getState()
  return state === 'loading' ? null : state === 'on'
}
/** 原因没有了，可以再问 */
const forgive = (which: (code: string) => boolean) => {
  explainer.forgive(which)
  answerer.forgive(which)
}

/** 真的要问的时候才看现在的书：排队的时候可能改过 */
const prepareFor =
  (source: Book, sentence: Sentence): Prepare =>
  async () => {
    const book = getData().library.book(source.id)
    const s = book?.sentences[book.indexOf(sentence.id)]
    if (!book || book.explanationState || !s || keyFor(book, s) !== keyFor(source, sentence)) return null
    const job = jobIn(book, [s], [])
    const list = await names.of(book, wholeText(job))
    const current = getData().library.book(source.id)
    const latest = current?.sentences[current.indexOf(sentence.id)]
    return current && !current.explanationState && latest && keyFor(current, latest) === keyFor(source, sentence) ? { ...job, names: list } : null
  }
const askFor = (book: Book, s: Sentence) => explainer.get(keyFor(book, s), prepareFor(book, s))

/** 往后多准备几句 */
const AHEAD = 3
let last = { bookId: '', native: '', index: -9 }
/**
 * 点到了一句，或者连续朗读走到了一句。没有解释过就去问。
 * 连着两句相邻的，多半是在一句句往下读，就往后多准备几句；只点一句时不多做，不多花钱。
 * quiet 是没有在读它，只是选了里面的几个词。
 */
export function openSentence(book: Book, s: Sentence, quiet = false): void {
  if (book.explanationState || !isConnected()) return
  const failed = asking.getState()[keyFor(book, s)]?.state === 'failed'
  if (s.explained === 'no' && !failed) void askFor(book, s).then((row) => row && stuck(book, s))
  if (quiet) return
  const sameBook = last.bookId === book.id && last.native === book.record.explainLang
  const onward = sameBook && s.index === last.index + 1
  const same = sameBook && s.index === last.index
  last = { bookId: book.id, native: book.record.explainLang, index: s.index }
  if (same) return
  if (!onward) {
    explainer.dropEarly()
    return
  }
  for (let i = s.index + 1; i <= s.index + AHEAD; i++) {
    const next = book.sentences[i]
    if (!next || next.chapter !== s.chapter) return
    if (next.explained === 'no') explainer.prepare(keyFor(book, next), prepareFor(book, next))
  }
}
/** 做好了却还是对不上（不该有的事）：说没做成，不要一直问下去 */
function stuck(source: Book, sentence: Sentence): void {
  const book = getData().library.book(source.id)
  const s = book?.sentences[book.indexOf(sentence.id)]
  if (book && !book.explanationState && s?.explained === 'no' && keyFor(book, s) === keyFor(source, sentence)) explainer.fail(keyFor(book, s), 'explain.bad')
}
/** 收起来了。没做成的不再记着，下次点到时重新问 */
export const closeSentence = (key: string): void => explainer.forgive((_, k) => k === key)
/** 再查一次 */
export const retrySentence = (book: Book, s: Sentence): void => void askFor(book, s)
/** 重新解释。没做成就抛出原因，还看旧的 */
export const redoSentence = (book: Book, s: Sentence): Promise<() => Promise<void>> => explainer.redo(keyFor(book, s), prepareFor(book, s))
/** 补查缺的词。改过切法带过来的解释没有自己的一行，照现在看到的写一行再补 */
export async function completeSentence(book: Book, s: Sentence): Promise<void> {
  const key = keyFor(book, s)
  const own = carried(s)
  const row = (await explainTable.get(key)) ?? (own && { ...own, key, bookId: book.id, native: book.record.explainLang, sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, model: '', prompt: PROMPT, flex: false, cost: 0, madeAt: Date.now() })
  await explainer.complete(key, prepareFor(book, s), row)
}
/** 这本书里有解释的句子有哪些。没有读进来的章也数得清 */
export const watchExplained = (bookId: string, native: string, listener: (keys: ReadonlySet<string>) => void): (() => void) => {
  const prefix = explainPrefix(bookId, native)
  return explainTable.watch(prefix, (keys) => listener(new Set(keys)))
}

/** 图片单独存，结果里只写它在哪里，这样“查过的”和收藏不会很大 */
const PICTURE = 'answers/'
export const pictureIn = (image: string): string | null => (image.startsWith(`answer:${PICTURE}`) ? image.slice('answer:'.length) : null)
const answerer: Answerer = createAnswerer({
  table: explainTable,
  ask,
  keep: keepStorage,
  async putPicture(image) {
    const path = PICTURE + (await fingerprint(image))
    await contentStore.put(path, image)
    return `answer:${path}`
  },
})
/** 词条、查询和问答全部删掉，放进来的图片也一起 */
export async function removeAnswers(): Promise<void> {
  await explainTable.removeAnswers()
  await contentStore.remove(cleanablePictures(getData(), [...(await contentStore.list(PICTURE)), ...cloud.under(PICTURE)]))
}
/** 正在查的、没有查到的词条、查询和问答 */
export const { answering } = answerer
export const forgetAnswer = answerer.forget
/** 还没有接上 AI，不用去试 */
const mustConnect = () => {
  if (isConnected() === false) throw new Error('explain.key')
}
/** 书里的一句，和它前后几句 */
const aroundOf = (place: Place | null, before: number, after: number): string[] => place?.book.sentences.slice(Math.max(0, place.index - before), place.index + after + 1).flatMap((s) => (s ? [s.text] : [])) ?? []

/** 要这个结果的词条。fresh 是重新解释 */
export async function askCard(r: ResultView, mode: boolean | 'study' = false): ReturnType<Answerer['card']> {
  const name = cardOf(r)
  if (!name) throw new Error('explain.bad')
  mustConnect()
  // 手动输入的词恰好也在书里出现，不代表用户选了那一句。
  const source = r.here ? r.place : null
  const seen = source?.book.sentences[source.index]?.text ?? r.senses[0]?.text ?? ''
  // 词表里有读音的用词表的，和卡片上写的才一样
  const said = name.kind === 'word' ? wordFacts(r.lang, { lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }).reading : undefined
  const got = await answerer.card({ ...name, study: mode === 'study', pos: r.pos, type: r.type, said: r.reading && !name.reading && r.reading !== r.query ? r.reading : said, seen }, { bookId: source?.book.id ?? null, fresh: mode === true })
  if (mode === 'study') {
    const saved = getData().records.favorites.get(r.draft.id)
    if (saved && hasSource(saved, r.draft)) {
      const result = { ...got.result, query: r.query, explainLang: nativeOf(r), ...(r.origin && { origin: r.origin }) }
      run(fillFavorites({ list: [{ id: saved.id, key: sourceKey(r.draft), meaning: r.meaning || result.meaning, detail: r.note, translation: r.draft.sentence?.translation ?? '', result }] }))
    }
  }
  return got
}
export type Picked = { bookId: string; sentenceId: string }
const placeAt = (at: Picked | null): Place | null => {
  const book = getData().library.book(at?.bookId)
  const index = book && at ? book.indexOf(at.sentenceId) : -1
  return book && index >= 0 ? { book, index } : null
}
const target = (at: Picked | null): string => (at && getData().library.book(at.bookId)?.record.explainLang) ?? nativeLang()
export const storedAnswer = (text: string, at: Picked | null, native: string = target(at)): Promise<LookupResult | null> => answerer.stored({ text, native }, detectLanguage(text).code, at)
/** 去哪里看写出来的 */
export const textKey = (text: string, at: Picked | null, native: string = target(at)): string => askKey(native, text, at)
export const pictureKey = (image: string, native: string = nativeLang()): string => imageKey(native, image)
/** 打字、选字问的 */
export async function askText(text: string, at: Picked | null, fresh = false, native: string = target(at), forced?: 'word' | 'phrase' | 'sentence'): ReturnType<Answerer['text']> {
  mustConnect()
  const place = placeAt(at)
  return answerer.text({ text, native, forced, around: aroundOf(place, 4, 2) }, detectLanguage(text).looksLikeSentence(text) ? 'sentence' : 'word', { place: at, bookId: at?.bookId ?? null, fresh })
}
export async function askPicture(image: string, fresh = false, native: string = nativeLang()): ReturnType<Answerer['picture']> {
  if (!fresh && isConnected() === false) {
    const saved = await answerer.storedPicture(image, native)
    if (saved) return saved
  }
  mustConnect()
  return answerer.picture(image, native, fresh)
}
type Subject = Pick<ResultView, 'lang' | 'explainLang' | 'kind' | 'query' | 'reading' | 'meaning' | 'note' | 'place' | 'here'>
/** 接着问。回答从 answering 里看，写完存在这条内容下面 */
export async function askMore(r: Subject, question: string): Promise<void> {
  const key = talkIn(r, question)
  if (isConnected() === false) {
    answering.setState({ [key]: { since: Date.now(), code: 'explain.key' } })
    throw new Error('explain.key')
  }
  await answerer.talk(r, question, { native: nativeOf(r), bookId: r.place?.book.id ?? null, around: r.here ? aroundOf(r.place, 3, 1) : [] })
}
export const talkIn = (r: Subject, question: string): string => answerer.talkOf(nativeOf(r), r, question)
export const keepTalk = (r: Subject, question: string, answer: string): Promise<void> => answerer.keepTalk(nativeOf(r), r, { question, answer })
export const dropTalk = (r: Subject, question: string): Promise<() => Promise<void>> => answerer.dropTalk(nativeOf(r), r, question)

/** 打开应用时叫一次，要在 queue.start() 以前 */
export function startExplainWork(): void {
  registerExplain({ ask, table: explainTable, names, keep: keepStorage })
  let tail = openrouter.connection.getState().tail
  openrouter.connection.subscribe((now) => {
    // 换了密钥、加了额度，因为它没做成的可以再问了
    if (now.state !== 'on') return
    if (now.tail !== tail) void loadCatalog('text')
    if (now.tail !== tail || (now.usage && (now.usage.limit === null || now.usage.used < now.usage.limit))) forgive((code) => code === 'explain.key' || code === 'openrouter.key' || code === 'openrouter.credit')
    tail = now.tail
  })
  globalThis.addEventListener?.('online', () => forgive((code) => code === 'offline'))
  // 换了模型，以前写错的、不接受的可以再试
  let model = modelFor('text').id
  useSettings.subscribe(() => {
    const now = modelFor('text').id
    if (now !== model) forgive((code) => code !== 'openrouter.key' && code !== 'openrouter.credit')
    model = now
  })
}

export { identifyVolumes } from './volumes.ts'
