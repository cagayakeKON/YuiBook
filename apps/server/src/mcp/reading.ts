import { type BookRecord, chapterId, chapterOf, type EditRecord, type ProgressRecord, type TextPack, textPack } from '@yuibook/shared'
import type { Files } from '../sync/files.ts'

/** 一章里读过的部分，用户改过的按改过的。n 是这一章的第几句 */
export interface ReadChapter {
  number: number
  title: string
  sentences: { n: number; id: string; text: string; paragraph: number }[]
}
/** 还看不了的原因，写给 AI 看 */
export class NotReadable extends Error {}

/** c003-0012.2 → 第 12 句、第 2 段。编号从小到大就是书里的先后 */
const placeIn = (sentence: string): [number, number] => {
  const [n = 0, piece = 0] = sentence
    .slice(sentence.indexOf('-') + 1)
    .split('.')
    .map(Number)
  return [n, piece]
}
const isAfter = (a: string, b: string): boolean => {
  const [[n, piece], [m, other]] = [placeIn(a), placeIn(b)]
  return n > m || (n === m && piece > other)
}
/** 盖住好几句的，后面几句不再出现；拆开的、改过的，换成现在的样子 */
export function edited(pack: TextPack, edits: readonly EditRecord[]): { id: string; text: string; paragraph: number }[] {
  const first = new Map(edits.map((e) => [e.sentenceId, e]))
  const covered = new Set(edits.flatMap((e) => e.covers.filter((c) => c !== e.sentenceId)))
  return pack.sentences.filter((s) => !covered.has(s.id)).flatMap((s) => (first.get(s.id)?.pieces ?? [s]).map(({ id, text }) => ({ id, text, paragraph: s.paragraph })))
}

/** 给外面的 AI 看的正文：只到用户读到的那一句 */
export function readingIn(files: Files, account: string, book: BookRecord, at: ProgressRecord | undefined, edits: readonly EditRecord[]) {
  if (book.sample) throw new NotReadable('This is a sample book that comes with the app. Its text is not on the server. Only imported books can be read.')
  if (!at?.sentenceId) throw new NotReadable('The user has not started reading this book yet, so there is nothing to show.')
  const here = at.sentenceId
  const last = Number(chapterOf(here).slice(1))
  return {
    /** 读到第几章 */
    last,
    async chapter(number: number): Promise<ReadChapter> {
      if (number > last) throw new NotReadable(`The user has only read up to chapter ${last}. Later chapters are not shown, to avoid spoilers.`)
      const id = chapterId(number)
      const bytes = await files.whole(account, `books/${book.id}/text/${id}.json`)
      if (!bytes) throw new NotReadable('The text of this chapter is not on the server yet. Ask the user to open YuiBook on the device where they imported the book and wait for it to finish syncing.')
      const pack = textPack.parse(JSON.parse(bytes.toString()))
      const all = edited(
        pack,
        edits.filter((e) => chapterOf(e.sentenceId) === id),
      )
      return { number, title: pack.title || (book.chapters[number - 1] ?? ''), sentences: all.map((s, i) => ({ n: i + 1, ...s })).filter((s) => number < last || !isAfter(s.id, here)) }
    },
  }
}
