import { NATIVE } from '@yuibook/languages'
import { type FavoriteKind, type FavoriteRecord, favoriteId, type GrammarPoint, type LookupResult, type RecordOf, type Word, wordClass } from '@yuibook/shared'
import type { FavoriteDraft } from '../commands/favorites.ts'
import type { Found } from '../find.ts'
import type { Book, DictionaryEntry, Library, Place, Sentence } from '../library.ts'
import { wordKey, wordText } from '../library.ts'
import type { DataState } from '../store.ts'
import { markText, markWord, type Segment } from './segments.ts'
import { positionOf } from './shelf.ts'

export type Tag = RecordOf['tags']

/** 词条的样子：读音、词性。优先用写法就是原形的那一处。意思每一句都可能不同，不从这里拿 */
export function headword(entry: DictionaryEntry, here?: Word): Word {
  if (here?.lemmaReading) return here
  const choices = here ? entry.places.filter((p) => sameWord(p.word, here)) : entry.places
  if (here && new Set(choices.map((p) => p.word.lemmaReading).filter(Boolean)).size > 1) return here
  const exact = choices.find((p) => wordText(p.book.sentences[p.index] as Sentence, p.word) === entry.lemma)
  return (exact ?? choices[0])?.word ?? (here as Word)
}

const source = (p: Place) => {
  const s = p.book.sentences[p.index] as Sentence
  return {
    explainLang: p.book.record.explainLang,
    sentence: { text: s.text, translation: s.translation },
    source: { from: 'book' as const, bookId: p.book.id, title: p.book.title, sentenceId: s.id },
  }
}
const tagOf = ({ pos, type, form }: Word) => ({ pos, ...(type ? { type } : {}), ...(form ? { form } : {}) })

/** 同一个词：写法、读音、词类都一样。分词器没有给读音的，算一样 */
export const sameWord = (a: Word, b: Word): boolean => a.lemma === b.lemma && wordClass(a) === wordClass(b) && (!a.lemmaReading || !b.lemmaReading || a.lemmaReading === b.lemmaReading)
/** 这个词在别处的意思。没有接上 AI 时给人参考，要写明不是这一句的 */
export const elsewhere = (library: Library, lang: string, word: Word, native: string = NATIVE): string => library.words.get(wordKey(lang, word.lemma))?.places.find((p) => p.book.record.explainLang === native && p.word.meaning && sameWord(p.word, word))?.word.meaning ?? ''

/** 收藏一个词：意思和说明是这一句里的 */
export function wordDraft(library: Library, place: Place, word: Word): FavoriteDraft {
  const lang = place.book.lang.code
  const entry = library.words.get(wordKey(lang, word.lemma))
  const head = entry ? headword(entry, word) : word
  const reading = head.lemmaReading ?? ''
  return {
    id: favoriteId('word', lang, word.lemma, reading),
    kind: 'word',
    lang,
    text: word.lemma,
    reading,
    meaning: word.meaning,
    detail: word.note,
    ...tagOf(head),
    ...source(place),
  }
}
/** 收藏一个词组，例如 気が利く */
export function phraseDraft(place: Place, phrase: { at: readonly [number, number]; meaning: string; note?: string | undefined }): FavoriteDraft {
  const lang = place.book.lang.code
  const text = wordText(place.book.sentences[place.index] as Sentence, phrase)
  return { id: favoriteId('word', lang, text, ''), kind: 'word', lang, text, meaning: phrase.meaning, detail: phrase.note ?? '', pos: 'X', type: 'phrase', ...source(place) }
}
export function sentenceDraft(place: Place): FavoriteDraft {
  const s = place.book.sentences[place.index] as Sentence
  const lang = place.book.lang.code
  return { id: favoriteId('sentence', lang, s.text), kind: 'sentence', lang, text: s.text, meaning: s.translation, detail: s.structure, ...source(place) }
}
export function grammarDraft(place: Place, g: GrammarPoint): FavoriteDraft {
  const lang = place.book.lang.code
  return { id: favoriteId('grammar', lang, g.title), kind: 'grammar', lang, text: g.title, meaning: g.meaning, detail: g.detail, ...source(place) }
}
/** 从查询里存的，或者自己写的 */
export function resultDraft(r: LookupResult, from: 'lookup' | 'own' = 'lookup'): FavoriteDraft {
  const kind: FavoriteKind = r.kind === 'grammar' ? 'grammar' : r.kind === 'sentence' || r.kind === 'image' ? 'sentence' : 'word'
  const example = r.senses[0]
  return {
    id: favoriteId(kind, r.lang, r.query, kind === 'word' ? r.reading : ''),
    kind,
    lang: r.lang,
    explainLang: r.explainLang ?? NATIVE,
    text: r.query,
    reading: r.reading,
    meaning: r.meaning,
    detail: r.note,
    pos: r.pos,
    ...(r.type ? { type: r.type } : {}),
    sentence: kind === 'sentence' || !example ? null : { text: example.text, translation: example.translation },
    source: { from },
    result: r,
  }
}

export interface FavoriteView {
  id: string
  record: FavoriteRecord
  kind: FavoriteKind
  lang: string
  text: string
  reading: string
  /** 书上的读音和词典不同，朗读时要送读音 */
  unusual: boolean
  meaning: string
  detail: string
  /** 在书里的哪一句。书移除了、句子删掉了就是 null */
  place: Place | null
  /** 出处的名字：书名，或者 lookup、own */
  book: Book | null
  bookTitle: string
  /** 原句，标出收藏的词 */
  line: Segment[]
  /** 朗读和复制用的整句 */
  sentence: string
  translation: string
  note: string
  /** 几台设备上写的不一样，还没有选 */
  notesDiffer: boolean
  tags: Tag[]
}

const matchesWord = (f: FavoriteRecord, w: Word) => w.lemma === f.text && (!f.reading || !w.lemmaReading || f.reading === w.lemmaReading)
/** 收藏记的那句现在在哪里。句子拆开过，就找真的有这个词的那一段 */
export function favoritePlace(library: Library, f: FavoriteRecord): Place | null {
  if (f.source.from !== 'book') return null
  const book = library.book(f.source.bookId)
  const index = book?.indexOf(f.source.sentenceId) ?? -1
  if (!book || index < 0) return null
  // 词组按写着的字找
  const fits = (s: Sentence | undefined) => !!s && (f.kind === 'sentence' || (f.kind === 'word' ? s.words.some((w) => matchesWord(f, w)) || (f.type === 'phrase' && s.text.includes(f.text)) : s.grammar.some((g) => g.title === f.text)))
  // 那一章还没有读进来：编号还在，位置就对
  if (!book.sentences[index] || fits(book.sentences[index]) || (book.record.explainLang !== (f.explainLang ?? NATIVE) && book.sentences[index]?.text === f.sentence?.text)) return { book, index }
  const group = book.sentences[index]?.group
  const near = book.sentences.find((s) => s?.group === group && fits(s))
  if (near) return { book, index: near.index }
  if (f.kind !== 'word') return null
  const other = library.words.get(wordKey(f.lang, f.text))?.places.find((p) => p.book === book && matchesWord(f, p.word))
  return other ? { book, index: other.index } : null
}

/** 收藏的词、词组、语法，现在在那一句里写着什么。那一句还没有读进来，或者没有解释，就是空的 */
function liveOf(s: Sentence | undefined, f: FavoriteRecord): { meaning: string; detail: string } {
  if (f.kind === 'grammar') {
    const g = s?.grammar.find((x) => x.title === f.text)
    return { meaning: g?.meaning ?? '', detail: g?.detail ?? '' }
  }
  const found = f.type === 'phrase' ? s?.phrases?.find((p) => wordText(s, p) === f.text) : s?.words.find((w) => matchesWord(f, w) && w.meaning)
  return { meaning: found?.meaning ?? '', detail: found?.note ?? '' }
}
/** 收藏时还没有解释，现在有了的。要补上哪些 */
export function unfilled({ library, records }: Pick<DataState, 'library' | 'records'>, bookIds: ReadonlySet<string>): { id: string; meaning: string; detail: string; translation: string }[] {
  return [...records.favorites.values()].flatMap((f) => {
    if (f.source.from !== 'book' || !bookIds.has(f.source.bookId) || (f.meaning && f.sentence?.translation)) return []
    const book = library.book(f.source.bookId)
    const s = book?.sentences[book.indexOf(f.source.sentenceId)]
    // 原文改过的不是同一句了
    if (book?.record.explainLang !== (f.explainLang ?? NATIVE) || !s?.translation || s.text !== f.sentence?.text) return []
    const now = f.kind === 'sentence' ? { meaning: s.translation, detail: s.structure } : liveOf(s, f)
    const meaning = f.meaning || now.meaning
    const translation = f.sentence.translation || s.translation
    return meaning === f.meaning && translation === f.sentence.translation ? [] : [{ id: f.id, meaning, detail: f.detail || now.detail, translation }]
  })
}

export function favoriteView({ library, records }: Pick<DataState, 'library' | 'records'>, f: FavoriteRecord): FavoriteView {
  const place = favoritePlace(library, f)
  // 仍可跳回原文，但换过解释语言的书不能覆盖收藏时的原句和译文。
  const live = place?.book.record.explainLang === (f.explainLang ?? NATIVE) ? place.book.sentences[place.index] : undefined
  const here = f.kind === 'word' ? live?.words.find((w) => matchesWord(f, w)) : undefined
  /** 收藏时没有记下读音的，才去全部的书里找。找一次要把读进来的正文都数一遍，回到书架时会卡一下 */
  const readingInBooks = () => {
    const entry = f.kind === 'word' && place ? library.words.get(wordKey(f.lang, f.text)) : undefined
    return entry && headword(entry, here).lemmaReading
  }
  // 单词的意思是收藏时那一句里的，以后不跟着变。那时还没有解释的，看现在有没有
  const now = f.kind === 'sentence' ? { meaning: '', detail: '' } : liveOf(live, f)
  const same = live?.text === (f.sentence?.text ?? f.text)
  const sentence = f.kind === 'sentence' ? (live?.text ?? f.text) : (live?.text ?? f.sentence?.text ?? '')
  const text = f.kind === 'sentence' ? sentence : f.text
  const line: Segment[] = live ? (f.kind === 'word' ? (f.type === 'phrase' ? markText(live.text, f.text) : markWord(live, f.text, f.reading)) : [{ text: live.text }]) : f.kind === 'word' && sentence.includes(f.text) ? splitAt(sentence, f.text) : sentence ? [{ text: sentence }] : []
  return {
    id: f.id,
    record: f,
    kind: f.kind,
    lang: f.lang,
    text,
    reading: f.own.reading ?? (f.reading || readingInBooks() || ''),
    unusual: !!here?.dictionaryReading,
    meaning: f.own.meaning ?? (f.kind === 'sentence' ? live?.translation || (live && !same ? '' : f.meaning) : f.meaning || now.meaning),
    detail: f.kind === 'sentence' ? live?.structure || (live && !same ? '' : f.detail) : f.detail || now.detail,
    place,
    book: place?.book ?? null,
    bookTitle: f.source.from === 'book' ? (place?.book.title ?? f.source.title) : '',
    line,
    sentence,
    translation: live?.translation || (live && !same ? '' : (f.sentence?.translation ?? '')),
    note: records.notes.get(f.id)?.text ?? '',
    notesDiffer: !!records.notes.get(f.id)?.others?.length,
    tags: f.tags.map((t) => records.tags.get(t)).filter((t) => t !== undefined),
  }
}
const splitAt = (text: string, part: string): Segment[] => {
  const i = text.indexOf(part)
  return [{ text: text.slice(0, i) }, { text: part, mark: true }, { text: text.slice(i + part.length) }].filter((s) => s.text)
}

export const allFavorites = (state: Pick<DataState, 'library' | 'records'>): FavoriteView[] => [...state.records.favorites.values()].sort((a, b) => b.createdAt - a.createdAt).map((f) => favoriteView(state, f))
export const allTags = (records: DataState['records']): Tag[] => [...records.tags.values()].sort((a, b) => a.order - b.order)

/** 当前已装入本机的词索引。仅列阅读进度内的原文，收藏出处即使回读过也单独保留。 */
export function wordEncounters(state: Pick<DataState, 'library' | 'records'>, v: FavoriteView, far: readonly Found[] = []) {
  const positions = new Map<Book, number>()
  const seen = new Set<string>()
  const out: (Place & { key: string } & ({ word: Word } | { excerpt: string }))[] = []
  const entry = state.library.words.get(wordKey(v.lang, v.text))
  for (const p of entry?.places ?? []) {
    const { book, index, word } = p
    if (v.place?.book.id === book.id && v.place.index === index) continue
    if (book.record.explainLang !== (v.record.explainLang ?? NATIVE)) continue
    if (v.reading && word.lemmaReading && v.reading !== word.lemmaReading) continue
    if (!positions.has(book)) positions.set(book, positionOf(state, book))
    if (index > (positions.get(book) ?? -1)) continue
    const sentence = book.sentences[index]
    if (!sentence) continue
    const key = `${book.id}/${sentence.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...p, key })
  }
  for (const { book, index, id, text } of far) {
    if (book.record.explainLang !== (v.record.explainLang ?? NATIVE) || (v.place?.book.id === book.id && v.place.index === index)) continue
    if (!positions.has(book)) positions.set(book, positionOf(state, book))
    const key = `${book.id}/${id}`
    if (index > (positions.get(book) ?? -1) || seen.has(key) || book.sentences[index]) continue
    seen.add(key)
    out.push({ book, index, key, excerpt: text })
  }
  return out
}

/** 生成只用于展示的上下文。编辑、标签、笔记仍绑定收藏原件。 */
export function encounterView(v: FavoriteView, p: ReturnType<typeof wordEncounters>[number]): FavoriteView {
  const { book, index } = p
  if ('excerpt' in p) return { ...v, book, bookTitle: book.title, place: { book, index }, line: markText(p.excerpt, v.text), sentence: p.excerpt, translation: '', meaning: '', detail: '' }
  const { word } = p
  const s = book.sentences[index]
  if (!s) return v
  return {
    ...v,
    book,
    bookTitle: book.title,
    place: { book, index },
    line: markWord(s, v.text, word.lemmaReading),
    sentence: s.text,
    translation: s.translation,
    reading: word.lemmaReading || v.reading,
    meaning: word.meaning,
    detail: word.note,
    unusual: !!word.dictionaryReading,
    record: { ...v.record, pos: word.pos, type: word.type, form: word.form },
  }
}

export function favoriteMatch(v: FavoriteView, query: string) {
  const q = query.trim().toLowerCase()
  const hit = (s: string) => s.toLowerCase().includes(q)
  if (!q) return null
  if (hit(v.text) || hit(v.reading)) return 'head'
  if (hit(v.meaning)) return 'meaning'
  if (hit(v.sentence)) return 'sentence'
  if (hit(v.note)) return 'note'
  return v.tags.some((t) => hit(t.name)) ? 'tag' : null
}
export interface FavoriteFilter {
  mine?: boolean
  kind: FavoriteKind | 'all'
  bookId: string
  tagId: string
  /** 不是从书里来的：自己加的，或者查询时存的 */
  from: '' | 'own' | 'lookup'
  /** 只看哪个外面的 AI 存的 */
  by: string
  query: string
  order: 'recent' | 'oldest' | 'book'
}
export function filterFavorites(list: FavoriteView[], f: FavoriteFilter): FavoriteView[] {
  const q = f.query.trim().toLowerCase()
  const found = list.filter(
    (v) => (!f.mine || !v.record.sample) && (f.kind === 'all' || v.kind === f.kind) && (!f.bookId || v.book?.id === f.bookId) && (!f.tagId || v.tags.some((t) => t.id === f.tagId)) && (!f.from || (v.record.source.from === f.from && !v.record.by)) && (!f.by || v.record.by === f.by) && (!q || favoriteMatch(v, q)),
  )
  if (f.order === 'oldest') found.reverse()
  if (f.order === 'book') {
    // 几本书之间还是最近存过的在前，一本书里面照它的先后
    const turns = [...new Set(found.map((v) => v.book))]
    const at = (v: FavoriteView) => v.place?.index ?? Number.MAX_SAFE_INTEGER
    found.sort((a, b) => turns.indexOf(a.book) - turns.indexOf(b.book) || at(a) - at(b))
  }
  return q ? found.sort((a, b) => Number(b.text.toLowerCase() === q) - Number(a.text.toLowerCase() === q)) : found
}
/** 同一本书的不挤在一起，几本书轮着来 */
export function interleave<T>(list: T[], group: (x: T) => string): T[] {
  const seen = new Map<string, number>()
  return list
    .map((x) => {
      const n = seen.get(group(x)) ?? 0
      seen.set(group(x), n + 1)
      return { x, n }
    })
    .sort((a, b) => a.n - b.n)
    .map((o) => o.x)
}
/** 复制到表格：一条一行，用制表符隔开 */
export const asTable = (list: FavoriteView[]): string =>
  list
    .map((v) =>
      [v.text, v.reading, v.meaning, v.kind === 'sentence' ? '' : v.sentence, v.note, v.tags.map((t) => t.name).join(' ')]
        .map((c) => c.replace(/[\t\n]+/g, ' '))
        .join('\t')
        .trimEnd(),
    )
    .join('\n')

/** 收藏过的原形，不区分读音。 */
export const savedLemmas = ({ records }: Pick<DataState, 'records'>, lang: string): ReadonlySet<string> => new Set([...records.favorites.values()].filter((f) => f.kind === 'word' && f.lang === lang).map((f) => f.text))
/** 正文按原形和读音标记。没有读音的沿用按原形匹配的规则。 */
const marked = (text: string, reading: string) => `${text}\0${reading}`
export function savedWords({ records }: Pick<DataState, 'records'>, lang: string): ReadonlySet<string> {
  const out = new Set<string>()
  for (const f of records.favorites.values())
    if (f.kind === 'word' && f.lang === lang) {
      out.add(marked(f.text, f.reading))
      out.add(f.text)
    }
  return out
}
export const wordSaved = (set: ReadonlySet<string>, word: Word) => (word.lemmaReading ? set.has(marked(word.lemma, word.lemmaReading)) || set.has(marked(word.lemma, '')) : set.has(word.lemma))
/** 写过笔记的句子，句尾留一个小点 */
export function notedSentences({ library, records }: Pick<DataState, 'library' | 'records'>, book: Book): ReadonlySet<string> {
  const out = new Set<string>()
  for (const id of records.notes.keys()) {
    const f = records.favorites.get(id)
    if (f?.kind !== 'sentence' || f.source.from !== 'book' || f.source.bookId !== book.id) continue
    const place = favoritePlace(library, f)
    const s = place?.book.sentences[place.index]
    if (s) out.add(s.id)
  }
  return out
}
/** 用户给收藏写过自己的意思时，在收藏它的那一句里优先用。别的句子里意思可能不同，不用 */
export function ownMeaning({ records }: Pick<DataState, 'records'>, id: string, s: { id: string; meaning: string }, native: string = NATIVE): string {
  const f = records.favorites.get(id)
  return (f?.source.from === 'book' && f.source.sentenceId === s.id && (f.explainLang ?? NATIVE) === native ? f.own.meaning : undefined) ?? s.meaning
}
