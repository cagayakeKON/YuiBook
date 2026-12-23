import { type FavoriteKind, type FavoriteRecord, favoriteId, type GrammarPoint, type LookupResult, type RecordOf, type Word } from '@yuibook/shared'
import type { FavoriteDraft } from '../commands/favorites.ts'
import type { Book, DictionaryEntry, Library, Place, Sentence } from '../library.ts'
import { wordKey, wordText } from '../library.ts'
import type { DataState } from '../store.ts'
import { markWord, type Segment } from './segments.ts'

export type Tag = RecordOf['tags']

/** 词条的样子：读音、意思、词性。优先用写法就是原形的那一处 */
export function headword(entry: DictionaryEntry): Word {
  const exact = entry.places.find((p) => wordText(p.book.sentences[p.index] as Sentence, p.word) === entry.lemma)
  return (exact ?? entry.places[0])?.word as Word
}

const source = (p: Place) => {
  const s = p.book.sentences[p.index] as Sentence
  return {
    sentence: { text: s.text, translation: s.translation },
    source: { from: 'book' as const, bookId: p.book.id, title: p.book.title, sentenceId: s.id },
  }
}
const tagOf = ({ pos, type, form }: Word) => ({ pos, ...(type ? { type } : {}), ...(form ? { form } : {}) })

export function wordDraft(library: Library, place: Place, word: Word): FavoriteDraft {
  const lang = place.book.lang.code
  const entry = library.words.get(wordKey(lang, word.lemma))
  const head = entry ? headword(entry) : word
  const reading = head.lemmaReading ?? ''
  return {
    id: favoriteId('word', lang, word.lemma, reading),
    kind: 'word',
    lang,
    text: word.lemma,
    reading,
    meaning: head.meaning,
    detail: head.note,
    ...tagOf(head),
    ...source(place),
  }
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
  tags: Tag[]
}

/** 收藏记的那句现在在哪里。句子拆开过，就找真的有这个词的那一段 */
export function favoritePlace(library: Library, f: FavoriteRecord): Place | null {
  if (f.source.from !== 'book') return null
  const book = library.book(f.source.bookId)
  const index = book?.indexOf(f.source.sentenceId) ?? -1
  if (!book || index < 0) return null
  const fits = (s: Sentence | undefined) => !!s && (f.kind === 'sentence' || (f.kind === 'word' ? s.words.some((w) => w.lemma === f.text) : s.grammar.some((g) => g.title === f.text)))
  // 那一章还没有读进来：编号还在，位置就对
  if (!book.sentences[index] || fits(book.sentences[index])) return { book, index }
  const group = book.sentences[index]?.group
  const near = book.sentences.find((s) => s?.group === group && fits(s))
  if (near) return { book, index: near.index }
  if (f.kind !== 'word') return null
  const other = library.words.get(wordKey(f.lang, f.text))?.places.find((p) => p.book === book)
  return other ? { book, index: other.index } : null
}

export function favoriteView({ library, records }: Pick<DataState, 'library' | 'records'>, f: FavoriteRecord): FavoriteView {
  const place = favoritePlace(library, f)
  const live = place?.book.sentences[place.index]
  const entry = f.kind === 'word' && place ? library.words.get(wordKey(f.lang, f.text)) : undefined
  const head = entry ? headword(entry) : undefined
  const grammar = f.kind === 'grammar' && live ? live.grammar.find((g) => g.title === f.text) : undefined
  const sentence = f.kind === 'sentence' ? (live?.text ?? f.text) : (live?.text ?? f.sentence?.text ?? '')
  const text = f.kind === 'sentence' ? sentence : f.text
  const line: Segment[] = live ? (f.kind === 'word' ? markWord(live, f.text) : [{ text: live.text }]) : f.kind === 'word' && sentence.includes(f.text) ? splitAt(sentence, f.text) : sentence ? [{ text: sentence }] : []
  return {
    id: f.id,
    record: f,
    kind: f.kind,
    lang: f.lang,
    text,
    reading: f.own.reading ?? head?.lemmaReading ?? f.reading,
    meaning: f.own.meaning ?? (f.kind === 'sentence' ? (live?.translation ?? f.meaning) : (head?.meaning ?? grammar?.meaning ?? f.meaning)),
    detail: f.kind === 'sentence' ? (live?.structure ?? f.detail) : (head?.note ?? grammar?.detail ?? f.detail),
    place,
    book: place?.book ?? null,
    bookTitle: f.source.from === 'book' ? (place?.book.title ?? f.source.title) : '',
    line,
    sentence,
    translation: live?.translation ?? f.sentence?.translation ?? '',
    note: records.notes.get(f.id)?.text ?? '',
    tags: f.tags.map((t) => records.tags.get(t)).filter((t) => t !== undefined),
  }
}
const splitAt = (text: string, part: string): Segment[] => {
  const i = text.indexOf(part)
  return [{ text: text.slice(0, i) }, { text: part, mark: true }, { text: text.slice(i + part.length) }].filter((s) => s.text)
}

export const allFavorites = (state: Pick<DataState, 'library' | 'records'>): FavoriteView[] => [...state.records.favorites.values()].sort((a, b) => b.createdAt - a.createdAt).map((f) => favoriteView(state, f))
export const allTags = (records: DataState['records']): Tag[] => [...records.tags.values()].sort((a, b) => a.order - b.order)

export interface FavoriteFilter {
  kind: FavoriteKind | 'all'
  bookId: string
  tagId: string
  query: string
  order: 'recent' | 'book'
}
export function filterFavorites(list: FavoriteView[], f: FavoriteFilter): FavoriteView[] {
  const q = f.query.trim().toLowerCase()
  const hit = (t: string) => t.toLowerCase().includes(q)
  const found = list.filter((v) => (f.kind === 'all' || v.kind === f.kind) && (!f.bookId || v.book?.id === f.bookId) && (!f.tagId || v.tags.some((t) => t.id === f.tagId)) && (!q || [v.text, v.reading, v.meaning, v.sentence, v.note, ...v.tags.map((t) => t.name)].some(hit)))
  if (f.order === 'recent') return found
  return [...found].sort((a, b) => (a.place?.index ?? Number.MAX_SAFE_INTEGER) - (b.place?.index ?? Number.MAX_SAFE_INTEGER))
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

/** 收藏过的词，正文里在下面加点 */
export const savedLemmas = ({ records }: Pick<DataState, 'records'>, lang: string): ReadonlySet<string> => new Set([...records.favorites.values()].filter((f) => f.kind === 'word' && f.lang === lang).map((f) => f.text))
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
/** 用户自己改过的意思优先 */
export const ownMeaning = ({ records }: Pick<DataState, 'records'>, id: string, meaning: string): string => records.favorites.get(id)?.own.meaning ?? meaning
