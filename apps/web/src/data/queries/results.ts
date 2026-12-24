import { language, NATIVE } from '@yuibook/languages'
import { type LookupRecord, type LookupResult, type ResultPart, type ResultRef, wordClass } from '@yuibook/shared'
import type { FavoriteDraft } from '../commands/favorites.ts'
import type { CardName } from '../explains/row.ts'
import type { DictionaryEntry, Place, Sentence } from '../library.ts'
import { wordKey } from '../library.ts'
import type { DataState } from '../store.ts'
import { favoriteView, grammarDraft, headword, ownMeaning, resultDraft, sameWord, sentenceDraft, wordDraft } from './favorites.ts'
import { glosses, markWord, type Segment } from './segments.ts'

/** 结果里拆开的一个词，标点跟着词走 */
export interface PartView extends ResultPart {
  n: number
  before: string
  after: string
  /** 没有解释的字，只是照着写出来，点不了 */
  bare?: boolean
  /** 书里的词才有：在句子里的位置，原形的读音 */
  at?: [number, number]
  lemmaReading?: string | undefined
}
export interface ResultView extends Omit<LookupResult, 'parts'> {
  ref: ResultRef
  parts: PartView[]
  /** 书上的读音和词典不同，朗读时要送读音 */
  unusual?: boolean
  /** 收藏时存什么 */
  draft: FavoriteDraft
  /** 从书里来的：在哪一句 */
  place: Place | null
  /** 就是从那一句点进来的，意思是那一句里的。false 是另外查的，只是书里正好有 */
  here: boolean
  /** 书里出现过的地方。meaning 是这个词在那一句里的意思 */
  occurrences: { place: Place; line: Segment[]; meaning: string }[]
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
function occurrences<P extends Place>(places: P[], here: Place | null, line: (s: Sentence) => Segment[], meaningOf: (p: P) => string = () => '') {
  const seen = new Set<string>()
  const list = places.filter((p) => {
    const key = `${p.book.id}/${p.index}`
    return !seen.has(key) && seen.add(key)
  })
  const mine = list.findIndex((p) => p.book === here?.book && p.index === here.index)
  if (mine > 0) list.unshift(...list.splice(mine, 1))
  return { total: list.length, occurrences: list.slice(0, 6).map((place) => ({ place, line: line(place.book.sentences[place.index] as Sentence), meaning: meaningOf(place) })) }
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
    const native = f.explainLang ?? NATIVE
    const s = v.place?.book.record.explainLang === native ? v.place.book.sentences[v.place.index] : undefined
    if (v.place && s && f.kind !== 'grammar') {
      const found = f.kind === 'word' ? resolveResult(state, { type: 'word', lang: f.lang, lemma: f.text, reading: f.reading, bookId: v.place.book.id, sentenceId: s.id }) : resolveResult(state, { type: 'sentence', bookId: v.place.book.id, sentenceId: s.id })
      if (found) return { ...found, ref, reading: v.reading, meaning: v.meaning, draft: { ...found.draft, id: f.id } }
    }
    const point = s?.grammar.find((g) => g.title === f.text)
    if (v.place && point) {
      const found = resolveResult(state, { type: 'grammar', id: point.id, bookId: v.place.book.id, sentenceId: v.place.book.sentences[v.place.index]?.id })
      if (found) return { ...found, ref, meaning: v.meaning, draft: { ...found.draft, id: f.id } }
    }
    const { sample: _s, v: _v, createdAt: _c, updatedAt: _u, by: _b, notedAt: _n, ...draft } = f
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
    return { ...freeResult({ ...base, explainLang: native, query: v.text, reading: v.reading, meaning: v.meaning, note: base.note || v.detail }, ref), draft }
  }
  if (ref.type === 'sentence') {
    const place = at(state, ref.bookId, ref.sentenceId)
    const s = place?.book.sentences[place.index]
    if (!place || !s) return null
    return {
      ...NONE,
      kind: 'sentence',
      lang: place.book.lang.code,
      explainLang: place.book.record.explainLang,
      query: s.text,
      meaning: s.translation,
      note: s.structure,
      grammar: s.grammar,
      parts: partsOf(s),
      ref,
      place,
      here: true,
      draft: sentenceDraft(place),
      occurrences: [],
      total: 0,
    }
  }
  if (ref.type === 'word') {
    const here = at(state, ref.bookId, ref.sentenceId)
    if (ref.bookId && !library.book(ref.bookId)) return null
    const native = library.book(ref.bookId)?.record.explainLang
    const word = here?.book.sentences[here.index]?.words.find((w) => w.lemma === ref.lemma && (!ref.reading || ref.reading === w.lemmaReading))
    const entry = library.words.get(wordKey(ref.lang, ref.lemma))
    // 没有说是哪一句的，先找解释过的
    const matches = entry?.places.filter((p) => (!native || p.book.record.explainLang === native) && (!ref.reading || p.word.lemmaReading === ref.reading))
    const best = here && word ? { ...here, word } : (matches?.find((p) => p.word.meaning) ?? matches?.[0])
    const s = best?.book.sentences[best.index]
    if (!best || !s) return null
    const head = entry ? headword(entry, best.word) : best.word
    const place = { book: best.book, index: best.index }
    const draft = wordDraft(library, place, best.word)
    const own = records.favorites.get(draft.id)?.own
    // 助词这类没有逐个收进来的，只有这一处
    const places = entry?.places.filter((p) => sameWord(p.word, best.word)) ?? []
    return {
      ...NONE,
      kind: 'word',
      lang: ref.lang,
      explainLang: place.book.record.explainLang,
      query: ref.lemma,
      reading: own?.reading ?? best.word.lemmaReading ?? head.lemmaReading ?? '',
      unusual: !!best.word.dictionaryReading,
      meaning: ownMeaning(state, draft.id, { id: s.id, meaning: best.word.meaning }, place.book.record.explainLang),
      note: best.word.note,
      pos: head.pos,
      ...(head.type ? { type: head.type } : {}),
      ref: here && word ? ref : { ...ref, bookId: place.book.id, sentenceId: s.id, loose: true },
      place,
      here: !!(here && word) && !ref.loose,
      draft,
      ...occurrences(
        places.length ? places : [best],
        place,
        (x) => markWord(x, ref.lemma, head.lemmaReading),
        (p) => (p.book.record.explainLang === place.book.record.explainLang ? p.word.meaning : ''),
      ),
    }
  }
  const found = library.grammar.get(ref.id)
  const place = at(state, ref.bookId, ref.sentenceId) ?? found?.places.find((p) => !ref.bookId || ref.bookId === p.book.id)
  const sentence = place?.book.sentences[place.index]
  if (!found || !place || !sentence) return null
  // 每一句写的是它在那一句里的作用
  const point = sentence.grammar.find((g) => g.id === ref.id)
  if (!point) return null
  const draft = grammarDraft(place, point)
  return {
    ...NONE,
    kind: 'grammar',
    lang: place.book.lang.code,
    explainLang: place.book.record.explainLang,
    query: point.title,
    meaning: ownMeaning(state, draft.id, { id: sentence.id, meaning: point.meaning }, place.book.record.explainLang),
    note: point.detail,
    ...(point.example ? { senses: [{ meaning: '', text: point.example, translation: '' }] } : {}),
    ref,
    place,
    here: ref.sentenceId !== undefined,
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
const freeResult = (r: LookupResult, ref: ResultRef): ResultView => ({ ...r, parts: joinPunctuation(r.parts), ref, draft: resultDraft(r), place: null, here: false, occurrences: [], total: 0 })

/** 结果跟随查询时的语言。没有记录语言的旧结果是简体中文 */
export const nativeOf = (r: Pick<ResultView, 'place' | 'explainLang'>): string => r.place?.book.record.explainLang ?? r.explainLang ?? NATIVE
/** 这个结果对应的词条。句子和图片没有 */
export function cardOf(r: ResultView): CardName | null {
  if (r.kind === 'sentence' || r.kind === 'image') return null
  const kind = r.kind === 'word' && r.type === 'phrase' ? 'phrase' : r.kind
  const sort = kind === 'word' ? wordClass(r) : 'other'
  return { native: nativeOf(r), lang: r.lang, kind, text: r.query, reading: kind === 'grammar' || r.reading === r.query || !language(r.lang).readingAbove ? '' : r.reading, sort: sort === 'other' ? '' : sort }
}
/** 还只有一行意思，没有各种意思和例句。示例书里的语法已经写了详细的 */
export const needsCard = (r: ResultView): boolean => cardOf(r) !== null && !r.senses.some((s) => s.meaning) && !(r.kind === 'grammar' && r.note)
/** 词条里的内容放进来。从句子里点开的、收藏的，最上面还是那一句里的意思；在书里另外找到的，换成一般的意思 */
export function withCard(r: ResultView, card: LookupResult): ResultView {
  const keep = (r.here || r.ref.type === 'favorite' || (r.ref.type === 'free' && needsCard(r))) && r.meaning
  // 在哪一句里看到的，也留着
  const seen = r.senses.filter((s) => !s.meaning && !card.senses.some((x) => x.text === s.text)).map((s) => ({ ...s, meaning: r.meaning }))
  const full: LookupResult = {
    ...card,
    explainLang: nativeOf(r),
    kind: r.kind,
    query: r.query,
    // 以前存的音标没有斜线
    reading: r.reading || language(r.lang).explain.spell(card.reading),
    meaning: keep || card.meaning || r.meaning,
    note: [...new Set([r.note, card.note])].filter(Boolean).join('\n'),
    related: card.related.length ? card.related : r.related,
    senses: [...seen, ...card.senses],
    pos: r.pos === 'X' ? card.pos : r.pos,
    ...(r.type ? { type: r.type } : {}),
  }
  // 从那一句里点开、那一句还没有解释的，先空着，解释好了会补上
  const draft = r.ref.type === 'favorite' ? r.draft : r.place ? { ...r.draft, meaning: r.draft.meaning || (r.here ? '' : card.meaning) } : resultDraft(full)
  return { ...r, ...full, parts: r.parts.length ? r.parts : joinPunctuation(card.parts), grammar: r.grammar, draft }
}
const partsOf = (s: Sentence): PartView[] => glosses(s).map(({ word, ...g }) => (word ? { ...word, ...g } : { ...g, bare: true, lemma: '', meaning: '', pos: 'X' }))
/** 书里的一句，换成刚写出来的样子 */
export const withSentence = (r: ResultView, s: Sentence): ResultView => ({ ...r, meaning: s.translation || r.meaning, note: s.structure || r.note, grammar: s.grammar.length ? s.grammar : r.grammar, parts: partsOf(s) })

/** 点结果里的一个词：书里有就用书里的，没有就带着它出现的那句话 */
export function partRef(state: State, r: ResultView, p: ResultPart): ResultRef {
  const entry = state.library.words.get(wordKey(r.lang, p.lemma)) ?? state.library.find(r.lang, p.lemma)
  const native = nativeOf(r)
  if (r.place && entry && r.place.book.sentences[r.place.index]?.words.some((w) => w.lemma === entry.lemma)) return { type: 'word', lang: r.lang, lemma: entry.lemma, bookId: r.place.book.id, sentenceId: r.place.book.sentences[r.place.index]?.id }
  const known = entry && localWord(entry, native)
  if (known) return known
  const line = r.lines.find((l) => l.text.includes(p.text))
  const whole = r.kind === 'sentence' || r.kind === 'image'
  const example = whole ? { text: line?.text ?? r.query, translation: line?.meaning ?? r.meaning } : r.senses[0]
  return {
    type: 'free',
    result: {
      ...NONE,
      kind: 'word',
      lang: r.lang,
      explainLang: native,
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
  const native = nativeOf(r)
  return findLocal(state, n.text, native) ?? { type: 'free', result: { ...NONE, kind: 'word', lang: r.lang, explainLang: native, query: n.text, reading: n.reading === n.text ? '' : n.reading, meaning: n.meaning } }
}
/** 结果里的一条语法，收藏时带着它出现的那句话 */
export function grammarIn(r: ResultView, g: ResultView['grammar'][number]): FavoriteDraft {
  if (r.place && g.id) return grammarDraft(r.place, { ...g, id: g.id })
  return resultDraft({ ...NONE, kind: 'grammar', lang: r.lang, explainLang: nativeOf(r), query: g.title, meaning: g.meaning, note: g.detail, senses: [{ meaning: '', text: r.query, translation: r.meaning }] })
}

/** 先找到语言对得上的那一处，避免打开时按书架顺序又选到了别的书 */
function localWord(entry: DictionaryEntry, native: string): ResultRef | null {
  const matches = entry.places.filter((p) => p.book.record.explainLang === native)
  const best = matches.find((p) => p.word.meaning) ?? matches[0]
  return best ? { type: 'word', lang: entry.lang, lemma: entry.lemma, bookId: best.book.id, sentenceId: best.book.sentences[best.index]?.id, loose: true } : null
}

/** 不用 AI 就能答的：收藏过的、书里的词和整句 */
export function findLocal(state: State, query: string, native: string = NATIVE, picked?: { bookId: string; sentenceId: string } | null): ResultRef | null {
  const q = query.trim()
  if (picked) {
    const place = at(state, picked.bookId, picked.sentenceId)
    const s = place?.book.sentences[place.index]
    if (!place || !s || place.book.record.explainLang !== native) return null
    if (s.text === q) return { type: 'sentence', ...picked }
    const word = s.words.find((w) => s.text.slice(...w.at) === q)
    return word ? { type: 'word', ...picked, lang: place.book.lang.code, lemma: word.lemma, reading: word.lemmaReading } : null
  }
  for (const f of state.records.favorites.values()) if (f.source.from !== 'book' && f.text === q && (f.explainLang ?? NATIVE) === native) return { type: 'favorite', id: f.id }
  const entry = state.library.find(null, q)
  const word = entry && localWord(entry, native)
  if (word) return word
  for (const book of state.library.books) {
    if (book.record.explainLang !== native) continue
    const s = book.sentences.find((x) => x?.text === q && x.translation)
    if (s) return { type: 'sentence', bookId: book.id, sentenceId: s.id }
  }
  return null
}

/** 重看历史时优先使用原位置。语言不再一致时显示当时保存的结果，旧版只记了简短释义。 */
export function historyRef(state: State, item: LookupRecord): ResultRef {
  const { ref, snapshot } = item
  const native = item.explainLang ?? NATIVE
  if (ref.type === 'free') return { ...ref, result: { ...ref.result, explainLang: item.explainLang ?? ref.result.explainLang ?? NATIVE } }
  const source = ref.type === 'favorite' ? state.records.favorites.get(ref.id) : state.library.book(ref.bookId)?.record
  const resolved = !source && ref.type !== 'favorite' && !ref.bookId ? resolveResult(state, ref) : null
  if (!source && !resolved) return ref
  if ((resolved ? nativeOf(resolved) : (source?.explainLang ?? NATIVE)) === native) return ref
  const kind = ref.type === 'favorite' ? (state.records.favorites.get(ref.id)?.kind ?? 'word') : ref.type
  const original = snapshot ?? { ...NONE, kind, lang: item.lang, query: item.query, meaning: item.meaning }
  return { type: 'free', saved: true, result: { ...original, explainLang: native } }
}

/** 最近查的在前。不看 updatedAt：撤销“清空”时它们会一起变成现在 */
export const byLooked = (a: LookupRecord, b: LookupRecord): number => (b.lookedAt ?? b.updatedAt) - (a.lookedAt ?? a.updatedAt)

/** 查过的，最近的在前。书移除以后，指着它的那些先不显示 */
export function lookupHistory(state: State, query = ''): LookupRecord[] {
  const q = query.trim().toLowerCase()
  return [...state.records.lookups.values()]
    .filter((l) => !q || l.query.toLowerCase().includes(q) || l.meaning.toLowerCase().includes(q))
    .filter((l) => resolveResult(state, historyRef(state, l)) !== null || unread(state, l.ref) !== null)
    .sort(byLooked)
}
