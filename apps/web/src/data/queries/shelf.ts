import type { BookRecord } from '@yuibook/shared'
import { sourcesOf } from '@yuibook/shared'
import type { Book, Chapter, Timeline } from '../library.ts'
import type { DataState } from '../store.ts'

type State = Pick<DataState, 'library' | 'records'>

/** 读到第几句。还没开始读是 -1 */
export function positionOf({ records }: Pick<State, 'records'>, book: Book): number {
  const p = records.progress.get(book.id)
  return p?.sentenceId ? Math.max(0, book.indexOf(p.sentenceId)) : -1
}
/** 正文从第几句到第几句（不含）。前面的彩页和后面的版权页不算 */
export function bodyOf(book: Book): { from: number; to: number } {
  const body = book.chapters.filter((c) => c.kind === 'body' && c.count)
  const last = body.at(-1)
  return { from: body[0]?.from ?? 0, to: last ? last.from + last.count : book.sentences.length }
}
export function percentOf(book: Book, position: number): number {
  const { from, to } = bodyOf(book)
  return position < from ? 0 : Math.min(100, Math.round(((position + 1 - from) / Math.max(1, to - from)) * 100))
}
/** 翻开一本新书，先看哪一章 */
export const firstChapter = (book: Book): Chapter | undefined => book.chapters.find((c) => c.kind === 'body') ?? book.chapters[0]

/** 最近读过的在前 */
export function recentBooks({ library, records }: State): Book[] {
  const opened = (b: Book) => records.progress.get(b.id)?.openedAt ?? 0
  return library.books.filter((b) => opened(b) > 0).sort((a, b) => opened(b) - opened(a))
}
/** 别的设备加的书，正文不在这台设备上 */
export const booksElsewhere = ({ records, content }: Pick<DataState, 'records' | 'content'>): number => [...records.books.values()].filter((b) => b.removedAt === null && !content.has(b.id)).length
export const removedSamples = ({ records }: Pick<State, 'records'>): number => [...records.books.values()].filter((b) => b.sample && b.removedAt !== null).length

/** 现在用的时间轴：选了录音就用录音，不然按长度估算 */
export const timelineOf = (book: Book): Timeline => (usesRecording(book) && book.recording ? book.recording : book.estimate)
export const usesRecording = (book: Book): boolean => book.recording !== null && book.record.voice === 'recording'
export const endOf = (t: Timeline, i: number): number => t.starts[i + 1] ?? t.duration
/** 隔了这么多秒没有字的声音，就不算挨着 */
export const ASIDE = 10
/**
 * 连续播放从哪一句开始。这一句没有时间时，从同一章前面最近的一句开始，读着读着就到了；
 * 前面没有，或者中间隔着一大段别的声音，就从后面最近的一句开始。
 */
export function playableFrom(book: Book, index: number): number {
  const chapter = book.chapterAt(index)
  const r = usesRecording(book) ? book.recording : null
  if (!r || !chapter || r.timed[index] || !r.heard[chapter.index]) return index
  const before = r.timed.lastIndexOf(true, index)
  const after = r.timed.indexOf(true, index)
  const near = before >= chapter.from && (after < 0 || (r.starts[after] ?? 0) - (r.stops[before] ?? 0) < ASIDE)
  return near || after < 0 ? before : after
}

export function findBooks(books: Book[], query: string): Book[] {
  const q = query.trim().toLowerCase()
  return q ? books.filter((b) => [b.title, b.section, b.author].some((t) => t.toLowerCase().includes(q))) : books
}
/** 这本书里收藏过东西的句子 */
export function savedSentences({ library, records }: State, book: Book): Set<number> {
  const out = new Set<number>()
  for (const item of records.favorites.values()) for (const f of sourcesOf(item)) if (f.source.from === 'book' && f.source.bookId === book.id) out.add(library.book(book.id)?.indexOf(f.source.sentenceId) ?? -1)
  out.delete(-1)
  return out
}

export interface ExcerptParagraph {
  key: number
  /** 段首不空格：对话，或者从段落中间开始的 */
  flush: boolean
  parts: { index: number; text: string; when: 'before' | 'here' | 'after' | 'none' }[]
}
/** 正文开头的第一句。章的标题另外写着，不算 */
function opening(book: Book): number {
  const { from } = bodyOf(book)
  const first = book.chapterAt(from)?.blocks?.find((b) => b.type === 'text' && b.style !== 'heading')
  return first?.type === 'text' ? (first.sentences[0]?.index ?? from) : from
}
/** 停在章名上时，从它后面的第一句开始。前面那一小截只从同一章里取，也不取章名 */
function around(book: Book, position: number): { at: number; from: number } {
  const chapter = book.chapterAt(position)
  const headings = new Set(chapter?.blocks?.flatMap((b) => (b.type === 'text' && b.style === 'heading' ? b.sentences.map((s) => s.index) : [])))
  const end = chapter ? chapter.from + chapter.count : 0
  let at = position
  while (headings.has(at) && at < end) at++
  if (at >= end) at = position
  return { at, from: at > (chapter?.from ?? 0) && !headings.has(at - 1) ? at - 1 : at }
}
/** 摊开的书右页上的那一段：停下来的那句，前面带一小截，后面接着往下 */
export function excerpt(book: Book, position: number): ExcerptParagraph[] {
  const start = opening(book)
  const { at, from } = position < 0 ? { at: start, from: start } : around(book, position)
  const out: ExcerptParagraph[] = []
  for (const s of book.sentences.slice(from, at + 10)) {
    if (!s) continue
    if (!out.length || s.opens) out.push({ key: s.index, flush: book.lang.startsFlush(s.text) || (!out.length && position > 0 && (s.index < at || !s.opens)), parts: [] })
    out.at(-1)?.parts.push({
      index: s.index,
      text: (s.index < at ? book.lang.tail(s.text) : s.text) + book.lang.space,
      when: position < 0 ? 'none' : s.index === at ? 'here' : s.index < at ? 'before' : 'after',
    })
  }
  return out
}

/** 示例书有没有改过，改过才有“恢复原样” */
export function isChanged({ records }: Pick<State, 'records'>, original: BookRecord): boolean {
  const now = records.books.get(original.id)
  if (!now) return false
  const main = (b: BookRecord) => JSON.stringify([b.title, b.volume || '', b.section, b.author, b.cover, b.look])
  const mine = (e: { bookId: string }) => e.bookId === original.id
  return main(now) !== main(original) || [...records.edits.values()].some(mine) || [...records.timing_edits.values()].some(mine)
}
