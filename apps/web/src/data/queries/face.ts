import type { Language } from '@yuibook/languages'
import type { BookLook, BookRecord } from '@yuibook/shared'
import { sampleCover } from '../content/index.ts'
import type { Book } from '../library.ts'

export interface Face {
  id: string
  title: string
  section: string
  author: string
  lang: Language
  look: BookLook
  cover: 'art' | 'image' | 'title'
  image: string
}
/** 一本书的样子，交给封面、印记这些部件 */
export function faceOf(book: Pick<Book, 'id' | 'title' | 'section' | 'author' | 'lang'> & { record: Pick<BookRecord, 'look' | 'cover'> }): Face {
  const { look, cover } = book.record
  return { id: book.id, title: book.title, section: book.section, author: book.author, lang: book.lang, look, cover: cover.kind, image: cover.kind === 'art' ? sampleCover(book.id) : cover.image }
}
const stripCache = new WeakMap<Book, number[]>()
/** 每句多长，画句子条用。没有读进来的按时间折算 */
export function stripLengths(book: Book): number[] {
  const cached = stripCache.get(book)
  if (cached) return cached
  const lengths = book.sentences.map((s, i) => (s ? book.lang.width(s.text) : ((book.estimate.starts[i + 1] ?? book.estimate.duration) - (book.estimate.starts[i] ?? 0)) * 6))
  stripCache.set(book, lengths)
  return lengths
}
