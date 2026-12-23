import type { LookupRecord, LookupResult, ResultPart, ResultRef } from '@yuibook/shared'
import type { FavoriteDraft } from '../commands/favorites.ts'
import type { Place, Sentence } from '../library.ts'
import { wordKey } from '../library.ts'
import type { DataState } from '../store.ts'
import { favoriteView, grammarDraft, headword, resultDraft, sentenceDraft, wordDraft } from './favorites.ts'
import { glosses, markWord, type Segment } from './segments.ts'

/** 结果里拆开的一个词，标点跟着词走 */
export interface PartView extends ResultPart {
  n: number
  before: string
  after: string
  /** 没有解释的字，只是照着写出来，点不了 */
  bare?: boolean
}
export interface ResultView extends Omit<LookupResult, 'parts'> {
  ref: ResultRef
  parts: PartView[]
  /** 收藏时存什么 */
  draft: FavoriteDraft
  /** 从书里来的：在哪一句 */
  place: Place | null
  /** 书里出现过的地方 */
  occurrences: { place: Place; line: Segment[] }[]
  total: number
}
type State = Pick<DataState, 'library' | 'records'>
const NONE = { parts: [], senses: [], related: [], grammar: [], lines: [], followUps: [], note: '', reading: '', pos: 'X' as const }

const at = (state: State, bookId?: string, sentenceId?: string): Place | null => {
  const book = state.library.book(bookId)
  const index = book?.indexOf(sentenceId) ?? -1
  return book && index >= 0 ? { book, index } : null
}
/** 正在看的那一处排第一，同一句只算一次，最多六处 */
function occurrences(places: Place[], here: Place | null, line: (s: Sentence) => Segment[]) {
  const seen = new Set<string>()
  const list = places.filter((p) => {
    const key = `${p.book.id}/${p.index}`
    return !seen.has(key) && seen.add(key)
  })
  const mine = list.findIndex((p) => p.book === here?.book && p.index === here.index)
  if (mine > 0) list.unshift(...list.splice(mine, 1))
  return { total: list.length, occurrences: list.slice(0, 6).map((place) => ({ place, line: line(place.book.sentences[place.index] as Sentence) })) }
}

/** 要看的那一句在哪一章，那一章还没有读进来。已经读进来了，或者书里没有它，就是 null */
export function unread(state: State, ref: ResultRef): { bookId: string; chapter: string } | null {
  const f = ref.type === 'favorite' ? state.records.favorites.get(ref.id) : undefined
  const from = f?.source.from === 'book' ? f.source : ref.type === 'word' || ref.type === 'sentence' || ref.type === 'grammar' ? ref : null
  const place = from && at(state, from.bookId, from.sentenceId)
  const chapter = place?.book.chapterAt(place.index)
  return place && chapter && !chapter.blocks ? { bookId: place.book.id, chapter: chapter.id } : null
}

/** 按记下的位置重新取出结果。书改过、移除过都按现在的来；找不到就是 null */
export function resolveResult(state: State, ref: ResultRef): ResultView | null {
  const { library, records } = state
  if (ref.type === 'free') return freeResult(ref.result, ref)
  if (ref.type === 'favorite') {
    const f = records.favorites.get(ref.id)
    if (!f) return null
    const v = favoriteView(state, f)
    const s = v.place?.book.sentences[v.place.index]
    if (v.place && s && f.kind !== 'grammar') {
      const found = f.kind === 'word' ? resolveResult(state, { type: 'word', lang: f.lang, lemma: f.text, bookId: v.place.book.id, sentenceId: s.id }) : resolveResult(state, { type: 'sentence', bookId: v.place.book.id, sentenceId: s.id })
      if (found) return { ...found, ref, reading: v.reading, meaning: v.meaning, draft: { ...found.draft, id: f.id } }
    }
    const point = v.place?.book.sentences[v.place.index]?.grammar.find((g) => g.title === f.text)
    if (v.place && point) {
      const found = resolveResult(state, { type: 'grammar', id: point.id, bookId: v.place.book.id, sentenceId: v.place.book.sentences[v.place.index]?.id })
      if (found) return { ...found, ref, meaning: v.meaning, draft: { ...found.draft, id: f.id } }
    }
    const { sample: _s, v: _v, createdAt: _c, updatedAt: _u, ...draft } = f
    const base: LookupResult = f.result ?? {
      ...NONE,
      kind: f.kind,
      lang: f.lang,
      query: f.text,
      meaning: v.meaning,
      pos: f.pos,
      ...(f.type ? { type: f.type } : {}),
      senses: f.sentence && f.kind !== 'sentence' ? [{ meaning: '', text: f.sentence.text, translation: f.sentence.translation }] : [],
    }
    return { ...freeResult({ ...base, query: v.text, reading: v.reading, meaning: v.meaning, note: base.note || v.detail }, ref), draft }
  }
  if (ref.type === 'sentence') {
    const place = at(state, ref.bookId, ref.sentenceId)
    const s = place?.book.sentences[place.index]
    if (!place || !s) return null
    return {
      ...NONE,
      kind: 'sentence',
      lang: place.book.lang.code,
      query: s.text,
      meaning: s.translation,
      note: s.structure,
      grammar: s.grammar,
      parts: glosses(s).map(({ word, ...g }) => (word ? { ...word, ...g } : { ...g, bare: true, lemma: '', meaning: '', pos: 'X' })),
      ref,
      place,
      draft: sentenceDraft(place),
      occurrences: [],
      total: 0,
    }
  }
  if (ref.type === 'word') {
    const entry = library.words.get(wordKey(ref.lang, ref.lemma))
    if (!entry) return null
    const here = at(state, ref.bookId, ref.sentenceId)
    const best = (here && entry.places.find((p) => p.book === here.book && p.index === here.index)) ?? entry.places[0]
    if (!best) return null
    const head = headword(entry)
    const place = { book: best.book, index: best.index }
    const draft = wordDraft(library, place, best.word)
    const own = records.favorites.get(draft.id)?.own
    return {
      ...NONE,
      kind: 'word',
      lang: ref.lang,
      query: ref.lemma,
      reading: own?.reading ?? head.lemmaReading ?? '',
      meaning: own?.meaning ?? head.meaning,
      note: head.note,
      pos: head.pos,
      ...(head.type ? { type: head.type } : {}),
      ref: { ...ref, bookId: place.book.id, sentenceId: (place.book.sentences[place.index] as Sentence).id },
      place,
      draft,
      ...occurrences(entry.places, place, (s) => markWord(s, ref.lemma)),
    }
  }
  const found = library.grammar.get(ref.id)
  const place = at(state, ref.bookId, ref.sentenceId) ?? found?.places[0] ?? null
  if (!found || !place?.book.sentences[place.index]) return null
  const draft = grammarDraft(place, found.point)
  return {
    ...NONE,
    kind: 'grammar',
    lang: place.book.lang.code,
    query: found.point.title,
    meaning: records.favorites.get(draft.id)?.own.meaning ?? found.point.meaning,
    note: found.point.detail,
    ...(found.point.example ? { senses: [{ meaning: '', text: found.point.example, translation: '' }] } : {}),
    ref,
    place,
    draft,
    ...occurrences(found.places, place, (s) => [{ text: s.text }]),
  }
}

/** 标点不单独占一格，跟着前面的词 */
export function joinPunctuation(list: ResultPart[]): PartView[] {
  const parts: PartView[] = []
  list.forEach((p, n) => {
    const last = parts.at(-1)
    if (p.pos === 'PUNCT' && last) last.after += p.text
    else parts.push({ ...p, n, before: '', after: '' })
  })
  return parts
}
/** AI 的回答、示例、自己写的 */
const freeResult = (r: LookupResult, ref: ResultRef): ResultView => ({ ...r, parts: joinPunctuation(r.parts), ref, draft: resultDraft(r), place: null, occurrences: [], total: 0 })

/** 点结果里的一个词：书里有就用书里的，没有就带着它出现的那句话 */
export function partRef(state: State, r: ResultView, p: ResultPart): ResultRef {
  const here = r.place ? { bookId: r.place.book.id, sentenceId: r.place.book.sentences[r.place.index]?.id } : {}
  if (state.library.words.has(wordKey(r.lang, p.lemma))) return { type: 'word', lang: r.lang, lemma: p.lemma, ...here }
  const known = state.library.find(r.lang, p.lemma)
  if (known) return { type: 'word', lang: r.lang, lemma: known.lemma, ...here }
  const line = r.lines.find((l) => l.text.includes(p.text))
  const whole = r.kind === 'sentence' || r.kind === 'image'
  const example = whole ? { text: line?.text ?? r.query, translation: line?.meaning ?? r.meaning } : r.senses[0]
  return {
    type: 'free',
    result: {
      ...NONE,
      kind: 'word',
      lang: r.lang,
      query: p.lemma,
      reading: p.lemma === p.text ? (p.reading ?? '') : '',
      meaning: p.meaning,
      pos: p.pos,
      ...(p.type ? { type: p.type } : {}),
      senses: example ? [{ meaning: '', text: example.text, translation: example.translation }] : [],
    },
  }
}

/** 相近的词：书里有就看书里的，没有就用查到时带着的读音和意思 */
export function relatedRef(state: State, r: ResultView, n: ResultView['related'][number]): ResultRef {
  return findLocal(state, n.text) ?? { type: 'free', result: { ...NONE, kind: 'word', lang: r.lang, query: n.text, reading: n.reading === n.text ? '' : n.reading, meaning: n.meaning } }
}
/** 结果里的一条语法，收藏时带着它出现的那句话 */
export function grammarIn(r: ResultView, g: ResultView['grammar'][number]): FavoriteDraft {
  if (r.place && g.id) return grammarDraft(r.place, { ...g, id: g.id })
  return resultDraft({ ...NONE, kind: 'grammar', lang: r.lang, query: g.title, meaning: g.meaning, note: g.detail, senses: [{ meaning: '', text: r.query, translation: r.meaning }] })
}

/** 不用 AI 就能答的：收藏过的、书里的词和整句 */
export function findLocal(state: State, query: string): ResultRef | null {
  const q = query.trim()
  for (const f of state.records.favorites.values()) if (f.source.from !== 'book' && f.text === q) return { type: 'favorite', id: f.id }
  const entry = state.library.find(null, q)
  if (entry) return { type: 'word', lang: entry.lang, lemma: entry.lemma }
  for (const book of state.library.books) {
    const s = book.sentences.find((x) => x?.text === q && x.translation)
    if (s) return { type: 'sentence', bookId: book.id, sentenceId: s.id }
  }
  return null
}

/** 查过的，最近的在前。书移除以后，指着它的那些先不显示 */
export function lookupHistory(state: State, query = ''): LookupRecord[] {
  const q = query.trim().toLowerCase()
  return [...state.records.lookups.values()]
    .filter((l) => !q || l.query.toLowerCase().includes(q) || l.meaning.toLowerCase().includes(q))
    .filter((l) => resolveResult(state, l.ref) !== null || unread(state, l.ref) !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt)
}
