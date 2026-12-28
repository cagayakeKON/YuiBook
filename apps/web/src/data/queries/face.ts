import type { Language } from '@yuibook/languages'
import type { BookLook, BookRecord } from '@yuibook/shared'
import { sampleCover } from '../content/index.ts'
import type { Book } from '../library.ts'

/** 空值随书名识别，单个减号表示隐藏。 */
export function volumeOf(title: string, override?: string): string {
  if (override) return override === '-' ? '' : override
  const name = title
    .normalize('NFKC')
    .trim()
    .replace(/[)】\]」』]$/, '')
    .trim()
  const part = name.match(/([上中下])巻$/)
  if (part) return part[1] ?? ''
  const number = name.match(/(?:第\s*|\bvol(?:ume)?\.?\s*|[\s(【[。:・#]|[\p{Script=Han}ぁ-んァ-ン])(\d{1,3}|\d\.\d{1,2}|\d{2}\.\d)\s*(?:巻|卷)?$/iu)
  if (number) return number[1] ?? ''
  const kanji = name.match(/([一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])[巻卷]$/)
  if (!kanji || /[百千〇零一二三四五六七八九十]$/.test(name.slice(0, kanji.index))) return ''
  const digit = (s: string) => '〇一二三四五六七八九'.indexOf(s)
  const [tens = '', units] = (kanji[1] ?? '').split('十')
  return String(units === undefined ? digit(tens) : (digit(tens) || 1) * 10 + digit(units))
}

export function bookVolume(book: Book, title = book.title, override = book.record.volume): string {
  const cached = book.record.volumeGuess
  return !override && cached?.title === title ? cached.value : volumeOf(title, override)
}

export function spineTitle(title: string, volume: string): string {
  if (!volume) return title
  const match = title.trimEnd().match(/\s*[（(【[]?(?:第\s*|\bvol(?:ume)?\.?\s*)?(?:[0-9０-９]+(?:[.．][0-9０-９]+)?\s*[巻卷]?|[一二三四五六七八九十上中下]+[巻卷])[)）】\]]?$/iu)
  if (!match?.index) return title
  const suffix = match[0].trim()
  const value = volumeOf(`Series ${suffix}`)
  if (value !== volume) return title
  return title.slice(0, match.index).trimEnd() || title
}

export function volumeTitle(book: Book, volume: string): string {
  return volume && book.record.volume && !book.title.endsWith(volume) ? `${book.title} · ${volume}` : book.title
}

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
