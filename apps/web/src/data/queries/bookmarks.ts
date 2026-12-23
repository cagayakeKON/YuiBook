import { chapterOf } from '@yuibook/shared'
import type { Records } from '../db/index.ts'
import type { Book } from '../library.ts'

export interface Bookmark {
  /** 现在是全书的第几句 */
  index: number
  /** 句子合并以后，同一个地方可能有好几条记录 */
  ids: string[]
  text: string
}

/** 夹书签的那一句删掉了，就挪到它后面的一句；它是那一章最后一句时，挪到前面的一句 */
function placeOf(book: Book, sentenceId: string): number {
  const index = book.indexOf(sentenceId)
  if (index >= 0) return index
  const chapter = book.chapters.find((c) => c.id === chapterOf(sentenceId))
  if (!chapter?.count) return -1
  const end = chapter.from + chapter.count
  for (let i = chapter.from; i < end; i++) if ((book.ids[i] ?? '') > sentenceId) return i
  return end - 1
}

/** 一本书里的书签，按在书里的先后排 */
export function bookmarksOf(records: Records['bookmarks'], book: Book): Bookmark[] {
  const places = new Map<number, Bookmark>()
  for (const r of records.values()) {
    if (r.bookId !== book.id) continue
    const index = placeOf(book, r.sentenceId)
    if (index < 0) continue
    const old = places.get(index)
    if (old) old.ids.push(r.id)
    else places.set(index, { index, ids: [r.id], text: book.sentences[index]?.text ?? r.text })
  }
  return [...places.values()].sort((a, b) => a.index - b.index)
}
