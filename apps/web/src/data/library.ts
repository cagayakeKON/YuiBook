import { type Language, language } from '@yuibook/languages'
import { type AudioTrack, type BookRecord, type ChapterKind, chapterOf, type EditRecord, type Explained, type ExplainPack, explainVersion, type GrammarPoint, isFunctionWord, type OutlineChapter, type Piece, sentenceId, type TextBlock, type TextMark, type TextPack, type TextSentence, type Word } from '@yuibook/shared'
import type { BookContent } from './content/index.ts'
import type { Records } from './db/index.ts'
import { currentPiece, type Filled, fill, type HowExplained, hasLetters, howExplained, pieceFor, pieceInOutline } from './explained.ts'
import type { ExplainRow } from './explains/row.ts'

/** 正文、解释、用户的修改合在一起以后的一句 */
export interface Sentence extends Filled {
  /** 全书的第几句 */
  index: number
  /** 在第几章 */
  chapter: number
  /** 是不是一段的开头 */
  opens: boolean
  /** 盖住它的那条修改（或原句）的编号 */
  group: string
  /** 合并过的，是原来的哪一句为止 */
  until: string
  /** 原书印在字上的注音、强调。改过的句子没有 */
  marks: TextMark[]
  /** 解释得怎样了 */
  explained: HowExplained
}
export type ChapterBlock = { key: string } & ({ type: 'text'; style: Extract<TextBlock, { type: 'text' }>['style']; sentences: Sentence[] } | Exclude<TextBlock, { type: 'text' }>)
export interface Chapter {
  index: number
  id: string
  title: string
  kind: ChapterKind
  /** 从全书的第几句开始，有几句 */
  from: number
  count: number
  /** 有几张图，多少个字 */
  images: number
  characters: number
  /** 分词做完了没有 */
  done: boolean
  /** 正文。还没有读进来时是 null */
  blocks: ChapterBlock[] | null
  /** 未载入正文的章，按当前句序（含拆合）核对解释缓存。 */
  explainVersions?: readonly string[]
}
/** 每句从第几秒开始 */
export interface Timeline {
  starts: number[]
  duration: number
}
/** 录音里每句的时间。没有时间的句子也有一个估计的开始，画时间轴用 */
export interface Recording extends Timeline {
  audio: AudioTrack
  /** 用户调过时间 */
  edited: boolean
  /** 相对原始或估算时间的偏移秒数。只记当前录音里用户改过的句子。 */
  shifts?: ReadonlyMap<string, number>
  /** 这一句的时间是不是真的 */
  timed: readonly boolean[]
  /** 每句到第几秒结束 */
  stops: readonly number[]
  /** 每一章在录音里有没有读到。版权页这类常常没有 */
  heard: readonly boolean[]
  /** 哪几章的时间只是按长短估计的 */
  rough: readonly boolean[]
}
export interface Book {
  id: string
  title: string
  section: string
  author: string
  lang: Language
  record: BookRecord
  /** 没有此项才可以把缺少的解释当作未查询。 */
  explanationState?: 'loading' | 'failed'
  chapters: Chapter[]
  /** 全书的句子，有几句就有几个。那一章还没有读进来时，位置上是 undefined */
  sentences: readonly (Sentence | undefined)[]
  /** 每句的编号，没有读进来的也有 */
  ids: readonly string[]
  /** 没有录音时，按句子长度估算，由 AI 语音来读 */
  estimate: Timeline
  recording: Recording | null
  /** 编号 → 现在是第几句。句子拆开、合并过，旧编号也找得到 */
  indexOf(sentenceId: string | null | undefined): number
  /** 第几句 → 在哪一章 */
  chapterAt(index: number): Chapter | undefined
}

/** 位置在句子里的一个词 */
export const wordText = (s: { text: string }, w: { at: readonly [number, number] }): string => s.text.slice(w.at[0], w.at[1])

export interface Place {
  book: Book
  index: number
}
export interface DictionaryEntry {
  lang: string
  lemma: string
  /** 在书里出现过的地方，按书架和句子的顺序 */
  places: (Place & { word: Word })[]
}
export interface Library {
  books: Book[]
  /** 这一份里的词用没用 AI 重新切的 */
  recut: boolean
  book(id: string | null | undefined): Book | undefined
  words: Pick<ReadonlyMap<string, DictionaryEntry>, 'get' | 'has'>
  /** 文中的写法 → 词条 */
  find(lang: string | null, text: string): DictionaryEntry | undefined
  grammar: Pick<ReadonlyMap<string, { point: GrammarPoint; places: Place[] }>, 'get'>
}
export const wordKey = (lang: string, lemma: string): string => `${lang}:${lemma}`

/** 书有哪几章。没有目录文件的（示例书），从正文里算 */
export const outlineOf = (content: BookContent, lang: Language): OutlineChapter[] =>
  content.outline?.chapters ??
  content.text.map((p) => ({
    id: p.chapter,
    title: p.title,
    kind: p.kind,
    characters: p.sentences.reduce((n, s) => n + s.text.length, 0),
    images: 0,
    ruby: 0,
    seconds: p.sentences.map((s) => lang.seconds(s.text)),
    done: true,
  }))

interface Source {
  id: string
  paragraph: number
  seconds: number
  text?: TextSentence
}
/** 一章原来的句子。还没有读进来时，只有编号和长短 */
const sourceOf = (chapter: OutlineChapter, text: TextPack | undefined): Source[] => (text ? text.sentences.map((s, n) => ({ id: s.id, paragraph: s.paragraph, seconds: chapter.seconds[n] ?? 0, text: s })) : chapter.seconds.map((seconds, n) => ({ id: sentenceId(chapter.id, n + 1), paragraph: -1, seconds })))
/** 原文的一句，还没有任何解释 */
export const plainPiece = ({ id, text, words, tokenHash }: Pick<TextSentence, 'id' | 'text' | 'words' | 'tokenHash'>): Piece => ({ id, text, tokenHash, translation: '', structure: '', words: words.map((w) => ({ ...w, meaning: '', note: '' })), grammar: [] })

/** 一句的位置：不管有没有读进来，编号和长短都知道 */
interface Slot {
  id: string
  group: string
  /** 盖住好几句的，最后一句是哪一句 */
  until: string
  seconds: number
  sentence?: Sentence
}
type Made = Map<string, { deps: unknown[]; sentence: Sentence }>
interface BuiltChapter {
  chapter: Chapter
  slots: Slot[]
  aliases: [string, string][]
  /** 做好的每一句。没有变的下次接着用，画面就不用重画 */
  made: Made
}
/** 一章的解释：跟着书来的，和 AI 做好存着的 */
interface Explains {
  native: string
  pack: ExplainPack | undefined
  rows: readonly ExplainRow[] | undefined
  /** 用不用 AI 重新切的词 */
  recut: boolean
}
/** 把用户的修改和解释叠到一章的原文上 */
function buildChapter(lang: Language, info: OutlineChapter, index: number, from: number, text: TextPack | undefined, { native, pack, rows, recut }: Explains, edits: EditRecord[], before: Made | undefined): BuiltChapter {
  const byFirst = new Map(edits.map((e) => [e.sentenceId, e]))
  const covered = new Set(edits.flatMap((e) => e.covers.filter((c) => c !== e.sentenceId)))
  const aliases: [string, string][] = []
  const slots: Slot[] = []
  const versions = !text && edits.length ? ([] as string[]) : undefined
  const paragraphs = new Map<number, Sentence[]>()
  const packed = new Map(pack?.sentences.flatMap((s) => (s.state === 'done' ? [[s.id, s] as const] : [])))
  const written = new Map<string, ExplainRow[]>()
  for (const r of rows ?? []) if (r.native === native) written.set(r.sentenceId, [...(written.get(r.sentenceId) ?? []), r])
  const made: Made = new Map()
  const original = new Map(text?.sentences.map((s) => [s.id, s]))
  let last: number | null = null
  for (const [n, s] of sourceOf(info, text).entries()) {
    if (covered.has(s.id)) continue
    const edit = byFirst.get(s.id)
    const pieces: (Piece | TextSentence | undefined)[] = edit ? edit.pieces : [s.text]
    const until = edit?.covers.at(-1) ?? s.id
    for (const stored of pieces) {
      const version = versions && info.explainVersions?.[n]
      const source = stored && original.get(stored.id)
      const p = stored && 'translation' in stored ? (source ? currentPiece(stored, source) : pieceInOutline(stored, version)) : stored
      if (!p) {
        // 目录能确定未手改分词的版本。混合了手改却还没拿到新正文时，不能把旧解释算作完成。
        versions?.push(stored && 'sourceTokenHash' in stored && stored.words.some((w) => w.overrides) ? '' : (version ?? ''))
        slots.push({ id: s.id, group: s.id, until: s.id, seconds: s.seconds })
        continue
      }
      const place = { index: from + slots.length, chapter: index, opens: s.paragraph !== last, group: s.id, until }
      versions?.push(explainVersion(p))
      const row = written.get(p.id)?.find((r) => r.text === p.text && r.tokenHash === p.tokenHash)
      const unchanged = source?.text === p.text ? source : undefined
      const manual = 'translation' in p ? pieceFor(p, native) : undefined
      const sample = unchanged && packed.get(p.id)
      const by = row ?? manual?.joined ?? (sample && sample.sourceVersion === explainVersion(p) ? sample : undefined)
      // 没有重新切过的句子，开关怎么拨都是同一份
      const deps = [native, p, by, unchanged, place.index, index, place.opens, s.id, until, recut && !!by?.recuts?.length]
      const old = before?.get(p.id)
      const sentence = old && same(old.deps, deps) ? old.sentence : { ...explainedPiece(manual ?? plainPiece(p), by, unchanged, recut), ...place, marks: unchanged?.marks ?? [] }
      made.set(p.id, { deps, sentence })
      last = s.paragraph
      slots.push({ id: p.id, group: s.id, until, seconds: edit ? lang.seconds(p.text) : s.seconds, sentence })
      const list = paragraphs.get(s.paragraph)
      if (list) list.push(sentence)
      else paragraphs.set(s.paragraph, [sentence])
    }
    // 旧编号指到现在的第一段；整句删掉了就没有
    const first = pieces[0]
    if (edit && first) for (const c of edit.covers) aliases.push([c, first.id])
  }
  const blocks = (text?.blocks ?? [...paragraphs.keys()].map((paragraph): TextBlock => ({ type: 'text', paragraph, style: 'body' }))).flatMap((b, n): ChapterBlock[] => {
    if (b.type !== 'text') return [{ ...b, key: `${b.type}-${n}` }]
    const sentences = paragraphs.get(b.paragraph)
    return sentences ? [{ type: 'text', style: b.style, sentences, key: `text-${b.paragraph}` }] : []
  })
  const explainVersions = versions ?? info.explainVersions
  return { chapter: { index, id: info.id, title: info.title, kind: info.kind, from, count: slots.length, images: info.images, characters: info.characters, done: info.done, blocks: text ? blocks : null, ...(!text && explainVersions && { explainVersions }) }, slots, aliases, made }
}
function explainedPiece({ joined: _, ...piece }: Piece, by: ExplainRow | Explained | undefined, source: TextSentence | undefined, recut: boolean): Filled & Pick<Sentence, 'explained'> {
  if (!by) return { ...piece, explained: howExplained(piece, null) }
  const refused = 'refused' in by && by.refused
  const full = refused ? piece : fill(piece, by, source, recut)
  // 跟着书来的都算有了，没有解释的词不用再问。改过切法带过来的，原来缺的还缺；带过来时用的是新切法、现在不用了的，原来的词可能没有意思
  const gaps = 'madeAt' in by || ('part' in by && by.part) || (!recut && !!by.recuts?.length)
  return { ...full, explained: gaps ? howExplained(full, refused ? 'refused' : 'done') : 'yes' }
}

function estimateOf(slots: Slot[]): Timeline {
  const starts: number[] = []
  let duration = 0
  for (const s of slots) {
    starts.push(duration)
    duration += s.seconds
  }
  return { starts, duration }
}

/** 从第 from 个到第 to 个（不含），按 lengths 分这一段时间，写下每个从哪里开始 */
function share(starts: number[], from: number, to: number, begin: number, end: number, lengthOf: (i: number) => number) {
  let total = 0
  for (let i = from; i < to; i++) total += lengthOf(i)
  let before = 0
  for (let i = from; i < to; i++) {
    starts[i] = begin + ((end - begin) * before) / (total || 1)
    before += lengthOf(i)
  }
}
/** 每句的时间是怎么来的。以前配的录音没有记下来，那时自己配的都是估计的 */
export const timingOf = (audio: AudioTrack): NonNullable<AudioTrack['timing']> => audio.timing ?? (audio.id.startsWith('user-') ? 'estimate' : 'align')

/**
 * 录音里每句的开始时间。拆开的句子按字数分，用户调过的优先。
 * 没有时间的句子，在前后两句有时间的中间按长短估计，另外记下它是估计的。
 */
function recordingOf(record: BookRecord, content: BookContent, slots: Slot[], chapters: Chapter[], adjusted: ReadonlyMap<string, number>): Recording | null {
  const audio = record.audio
  if (!audio) return null
  const packs = content.timing[audio.id]
  if (!packs?.length) return null
  const known = new Map(packs.flatMap((p) => Object.entries(p.starts)))
  const ends = new Map(packs.flatMap((p) => Object.entries(p.ends)))
  const { duration } = audio
  const at = (i: number) => slots[i] as Slot
  const seconds = (i: number) => at(i).seconds || 1
  const letters = (i: number) => at(i).sentence?.text.length || 1

  /** 有时间的句子。拆开的几段是一组；我们自己存出去的歌词里，拆出来的那段也有自己的时间，就另起一组 */
  const groups: { from: number; to: number; begin: number; end: number | undefined }[] = []
  for (let i = 0; i < slots.length; ) {
    const { id, group, until } = at(i)
    const begin = known.get(id) ?? (at(i - 1)?.group === group ? undefined : known.get(group))
    let to = i + 1
    while (to < slots.length && at(to).group === group && !((known.get(at(to).id) ?? -1) > (begin ?? 0))) to++
    const end = at(to)?.group === group ? undefined : ends.get(until)
    if (begin !== undefined) groups.push({ from: i, to, begin, end: end !== undefined && end > begin ? end : undefined })
    i = to
  }
  const starts: number[] = slots.map(() => 0)
  const timed = slots.map(() => false)
  const closed = new Map<number, number>()
  share(starts, 0, groups[0]?.from ?? slots.length, 0, groups[0]?.begin ?? duration, seconds)
  groups.forEach((g, n) => {
    const next = groups[n + 1]
    const limit = next?.begin ?? duration
    const rest = next?.from ?? slots.length
    // 中间夹着没有时间的句子时，按长短分给它们一部分
    let mine = 0
    let all = 0
    for (let i = g.from; i < rest; i++) {
      if (i < g.to) mine += seconds(i)
      all += seconds(i)
    }
    const end = Math.min(limit, g.end ?? (rest > g.to ? g.begin + ((limit - g.begin) * mine) / all : limit))
    share(starts, g.from, g.to, g.begin, end, letters)
    share(starts, g.to, rest, end, limit, seconds)
    timed.fill(true, g.from, g.to)
    if (g.end !== undefined) closed.set(g.to - 1, end)
  })
  const shifts = new Map<string, number>()
  slots.forEach((s, i) => {
    const t = adjusted.get(s.id)
    if (t === undefined) return
    shifts.set(s.id, t - (starts[i] ?? 0))
    starts[i] = t
    timed[i] = true
  })
  // 有时间的句子读到下一句有时间的为止，中间没有时间的几句也在里面，不会读到一半被切掉
  const stops: number[] = slots.map(() => duration)
  let next = duration
  for (let i = slots.length - 1; i >= 0; i--) {
    const end = closed.get(i)
    stops[i] = end !== undefined && end > (starts[i] ?? 0) ? end : timed[i] ? next : (starts[i + 1] ?? duration)
    if (timed[i]) next = starts[i] ?? next
  }
  return { audio, starts, duration, shifts, edited: shifts.size > 0, timed, stops, heard: chapters.map((c) => timed.slice(c.from, c.from + c.count).includes(true)), rough: chapters.map((c) => c.count > 0 && (packs.find((p) => p.chapter === c.id)?.by ?? timingOf(audio)) === 'estimate') }
}

type Cache = Map<string, { deps: unknown[]; built: BuiltChapter }>
function buildBook(record: BookRecord, content: BookContent, edits: EditRecord[], adjusted: ReadonlyMap<string, number>, cache: Cache, recut: boolean): Book {
  const lang = language(record.lang)
  const texts = new Map(content.text.map((p) => [p.chapter, p]))
  const native = record.explainLang
  const packs = new Map((content.explainLang ?? 'zh-Hans') === native ? content.explain.map((p) => [p.chapter, p]) : [])
  const built: BuiltChapter[] = []
  let from = 0
  // 没有目录文件的，正文一换就要重新算；有的话，只有那一章变了才重新做
  outlineOf(content, lang).forEach((info, index) => {
    const text = texts.get(info.id)
    const explains: Explains = { native, pack: packs.get(info.id), rows: content.rows?.[info.id], recut }
    const mine = edits.filter((e) => chapterOf(e.sentenceId) === info.id)
    const deps = [record.lang, native, content.outline ? info : text, index, from, text, explains.pack, explains.rows, recut, ...mine]
    const key = `${record.id}/${info.id}`
    const old = cache.get(key)
    const made = old && same(old.deps, deps) ? old.built : buildChapter(lang, info, index, from, text, explains, mine, old?.built.made)
    cache.set(key, { deps, built: made })
    built.push(made)
    from += made.slots.length
  })
  const slots = built.flatMap((b) => b.slots)
  const chapters = built.map((b) => b.chapter)
  const byId = new Map(slots.map((s, i) => [s.id, i]))
  const aliases = new Map(built.flatMap((b) => b.aliases))
  return {
    id: record.id,
    title: record.title,
    section: record.section,
    author: record.author,
    lang,
    record,
    ...(content.explanationState && { explanationState: content.explanationState }),
    chapters,
    sentences: slots.map((s) => s.sentence),
    ids: slots.map((s) => s.id),
    estimate: estimateOf(slots),
    recording: recordingOf(record, content, slots, chapters, adjusted),
    indexOf(id) {
      if (!id) return -1
      return byId.get(id) ?? byId.get(aliases.get(id) ?? '') ?? -1
    },
    chapterAt: (index) => chapters.find((c) => index >= c.from && index < c.from + c.count),
  }
}

const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** 由数据算出书架。没有变过的书沿用上次的结果，画面就不用重画。recut 是用不用 AI 重新切的词 */
export function createLibraryBuilder() {
  const cache = new Map<string, { deps: unknown[]; book: Book }>()
  const chapters: Cache = new Map()
  let last: Library | null = null
  return (records: Records, content: ReadonlyMap<string, BookContent>, recut: boolean): Library => {
    const books: Book[] = []
    for (const record of records.books.values()) {
      const c = content.get(record.id)
      if (record.removedAt !== null || !c) continue
      const edits = [...records.edits.values()].filter((e) => e.bookId === record.id)
      const times = [...records.timing_edits.values()].filter((t) => t.bookId === record.id && t.audioId === record.audio?.id)
      const deps = [record, c, recut, ...edits, ...times]
      const old = cache.get(record.id)
      if (old && same(old.deps, deps)) {
        books.push(old.book)
        continue
      }
      const book = buildBook(record, c, edits, new Map(times.map((t) => [t.sentenceId, t.start])), chapters, recut)
      cache.set(record.id, { deps, book })
      books.push(book)
    }
    const live = new Set(books.map((b) => b.id))
    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id)
    for (const key of chapters.keys()) if (!live.has(key.slice(0, key.indexOf('/')))) chapters.delete(key)
    books.sort((a, b) => a.record.addedAt - b.record.addedAt)
    if (last?.recut === recut && same(last.books, books)) return last
    last = indexLibrary(books, recut)
    return last
  }
}

interface Index {
  words: ReadonlyMap<string, DictionaryEntry>
  grammar: ReadonlyMap<string, { point: GrammarPoint; places: Place[] }>
  forms: ReadonlyMap<string, DictionaryEntry>
}
function indexWords(books: Book[]): Index {
  const words = new Map<string, DictionaryEntry>()
  const forms = new Map<string, DictionaryEntry>()
  const grammar = new Map<string, { point: GrammarPoint; places: Place[] }>()
  for (const book of books) {
    const lang = book.lang.code
    book.sentences.forEach((s, index) => {
      if (!s) return
      for (const w of s.words) {
        // 还没有解释的也要，这样才查得到它在书里出现过。助词有解释的才要
        if (!w.meaning && (isFunctionWord(w) || !hasLetters(wordText(s, w)))) continue
        const key = wordKey(lang, w.lemma)
        const entry = words.get(key) ?? { lang, lemma: w.lemma, places: [] }
        words.set(key, entry)
        entry.places.push({ book, index, word: w })
        const form = wordKey(lang, wordText(s, w).toLowerCase())
        if (!forms.has(form)) forms.set(form, entry)
      }
      for (const g of s.grammar) {
        const entry = grammar.get(g.id) ?? { point: g, places: [] }
        grammar.set(g.id, entry)
        entry.places.push({ book, index })
      }
    })
  }
  return { words, forms, grammar }
}
export function indexLibrary(books: Book[], recut = false): Library {
  // 做一章解释时，书一会儿变一次，用到时才重新算。一种语言一份：看英语的收藏，不用把刚读过的日语长篇数一遍
  const made = new Map<string, Index>()
  const langs = [...new Set(books.map((b) => b.lang.code))]
  const byId = new Map(books.map((b) => [b.id, b]))
  const index = (lang: string): Index | undefined => {
    if (!langs.includes(lang)) return undefined
    const known = made.get(lang) ?? indexWords(books.filter((b) => b.lang.code === lang))
    made.set(lang, known)
    return known
  }
  const word = (key: string) => index(key.slice(0, key.indexOf(':')))?.words.get(key)
  return {
    books,
    recut,
    book: (id) => (id ? byId.get(id) : undefined),
    words: { get: word, has: (key) => word(key) !== undefined },
    grammar: {
      get(id) {
        for (const l of langs) {
          const found = index(l)?.grammar.get(id)
          if (found) return found
        }
        return undefined
      },
    },
    find(lang, text) {
      for (const l of lang ? [lang] : langs) {
        const { words, forms } = index(l) ?? {}
        const found = words?.get(wordKey(l, text)) ?? words?.get(wordKey(l, text.toLowerCase())) ?? forms?.get(wordKey(l, text.toLowerCase()))
        if (found) return found
      }
      return undefined
    },
  }
}
