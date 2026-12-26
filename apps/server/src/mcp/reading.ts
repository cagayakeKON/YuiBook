import { type BookRecord, chapterId, chapterOf, type EditRecord, type ProgressRecord, type TextPack } from '@yuibook/shared'
import { z } from 'zod'
import { Refused } from '../auth/accounts.ts'
import type { Files } from '../sync/files.ts'

/** 一章里读过的部分，用户改过的按改过的。n 是这一章的第几句 */
export interface ReadChapter {
  number: number
  title: string
  sentences: { n: number; id: string; text: string; paragraph: number }[]
}
/** 还看不了的原因，写给 AI 看 */
export class NotReadable extends Error {}

const chapterText = z.object({ version: z.literal(1), chapter: z.string(), title: z.string().default(''), sentences: z.array(z.object({ id: z.string(), text: z.string(), paragraph: z.number().int() })) })
/** 盖住好几句的，后面几句不再出现；拆开的、改过的，换成现在的样子 */
export function edited(pack: { sentences: Pick<TextPack['sentences'][number], 'text' | 'id' | 'paragraph'>[] }, edits: readonly EditRecord[]): { id: string; text: string; paragraph: number }[] {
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
  const uncertain = () => new NotReadable('The synced reading position does not match this text. Wait for YuiBook to sync the position again.')
  if (at.id !== book.id || !Number.isSafeInteger(last) || last < 1 || last > book.chapters.length || chapterId(last) !== chapterOf(here)) throw uncertain()
  let bytesLeft = 64 * 1024 * 1024
  const load = async (number: number): Promise<ReadChapter> => {
    const id = chapterId(number)
    const path = `books/${book.id}/text/${id}.json`
    const entry = files.one(account, path)
    if (!entry?.file) throw new NotReadable('The text of this chapter is not on the server yet. Wait for it to finish syncing.')
    if (entry.file.size > 32 * 1024 * 1024) throw new NotReadable('This chapter exceeds the reading budget.')
    bytesLeft -= entry.file.size
    if (bytesLeft < 0) throw new NotReadable('This passage exceeds the scan budget. Continue at this chapter.')
    const bytes = await files.whole(account, path).catch((e: unknown) => {
      if (e instanceof Refused && e.problem === 'notFound') throw new NotReadable('A chapter part is unavailable. Wait for syncing to finish.')
      throw e
    })
    if (!bytes || files.one(account, path)?.seq !== entry.seq) throw uncertain()
    let pack: z.output<typeof chapterText>
    try {
      pack = chapterText.parse(JSON.parse(bytes.toString()))
    } catch {
      throw uncertain()
    }
    if (pack.chapter !== id) throw uncertain()
    const changes = edits.filter((e) => e.bookId === book.id && chapterOf(e.sentenceId) === id)
    const all = edited(pack, changes)
    if (new Set(all.map((s) => s.id)).size !== all.length || all.some((s) => chapterOf(s.id) !== id)) throw uncertain()
    let end = all.length
    if (number === last) {
      const index = all.findIndex((s) => s.id === here)
      if (index < 0) throw uncertain()
      const edit = changes.find((e) => e.pieces.some((p) => p.id === here))
      // 旧进度没有保存定位句。不能据此把同名的合并句也放开。
      const confirmed = at.anchorText !== undefined ? at.anchorText === all[index]?.text : !edit || edit.covers.length === 1
      if (!confirmed && !edit) throw uncertain()
      end = index + Number(confirmed)
    }
    return { number, title: pack.title || book.chapters[number - 1] || '', sentences: all.slice(0, end).map((s, i) => ({ n: i + 1, ...s })) }
  }
  let boundary: Promise<ReadChapter> | undefined
  let recent: ReadChapter | undefined
  return {
    last,
    async chapter(number: number) {
      if (!Number.isSafeInteger(number) || number < 1) throw uncertain()
      if (number > last) throw new NotReadable(`The user has only read up to chapter ${last}. Later chapters are not shown, to avoid spoilers.`)
      boundary ??= load(last)
      const current = await boundary
      if (number === last) return current
      if (recent?.number !== number) recent = await load(number)
      return recent
    },
  }
}
