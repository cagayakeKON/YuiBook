import { bookmarkId, chapterOf, editId, type RecordOf, sourcesOf, type TextPack, textPack, timingEditId, withSources } from '@yuibook/shared'
import { z } from 'zod'
import type { Write } from '../db/index.ts'
import { defineCommand, drop, put } from './core.ts'

/** 第几个字开始。空白不算，各处去掉的空白不一样多 */
function startsOf({ sentences }: TextPack): { id: string; at: number }[] {
  let at = 0
  return sentences.map(({ id, text }) => {
    const start = at
    at += text.replace(/\s/g, '').length
    return { id, at: start }
  })
}
/** 同一章在两台设备上分句不一样时：这边的第几句，是那边的第几句。编号没有变的不写 */
export function movesBetween(mine: TextPack, theirs: TextPack): Map<string, string> {
  const there = startsOf(theirs)
  const moves = new Map<string, string>()
  let n = 0
  for (const { id, at } of startsOf(mine)) {
    while ((there[n + 1]?.at ?? Number.POSITIVE_INFINITY) <= at) n++
    const to = there[n]?.id
    if (to && to !== id) moves.set(id, to)
  }
  return moves
}
/** c003-0012.2 这样拆开过的，后面的小号留着 */
export const movedId = (moves: ReadonlyMap<string, string>, id: string): string => {
  const [whole = id, ...rest] = id.split('.')
  return [moves.get(whole) ?? whole, ...rest].join('.')
}

/** 换成云端的那一份正文时，进度、书签、收藏、修改跟着换到对应的句子 */
export const moveSentences = defineCommand({
  name: 'book.moveSentences',
  description: '正文换了一种分句，把记着的位置挪到对应的句子',
  input: z.object({ bookId: z.string(), moves: z.record(z.string(), z.string()), theirs: textPack }),
  plan({ records }, { bookId, moves: list, theirs }) {
    const moves = new Map(Object.entries(list))
    const texts = new Map(theirs.sentences.map((s) => [s.id, s.text]))
    const to = (id: string) => movedId(moves, id)
    /** 那一句的文字已经和新的对得上，就是按新的编号记的，不用挪 */
    const isRight = (id: string, text: string | undefined) => !!text && texts.get(id) === text
    const stays = (id: string | null | undefined, text?: string) => !id || chapterOf(id) !== theirs.chapter || to(id) === id || isRight(id, text)
    const out: Write[] = []
    const gone: Write[] = []
    const rename = <K extends 'bookmarks' | 'edits' | 'timing_edits'>(collection: K, old: RecordOf[K], next: RecordOf[K]) => {
      gone.push(drop(collection, old.id))
      out.push(put(collection, next))
    }
    const at = records.progress.get(bookId)
    if (at?.sentenceId && !stays(at.sentenceId)) out.push(put('progress', { ...at, sentenceId: to(at.sentenceId) }))
    for (const b of records.bookmarks.values()) if (b.bookId === bookId && !stays(b.sentenceId, b.text)) rename('bookmarks', b, { ...b, id: bookmarkId(bookId, to(b.sentenceId)), sentenceId: to(b.sentenceId) })
    for (const f of records.favorites.values()) {
      const list = sourcesOf(f)
      const next = list.map((c) => (c.source.from === 'book' && c.source.bookId === bookId && !stays(c.source.sentenceId, c.sentence?.text) ? { ...c, source: { ...c.source, sentenceId: to(c.source.sentenceId) } } : c))
      if (next.some((v, i) => v !== list[i])) out.push(put('favorites', withSources(f, next)))
    }
    for (const e of records.edits.values()) if (e.bookId === bookId && !stays(e.sentenceId)) rename('edits', e, { ...e, id: editId(bookId, to(e.sentenceId)), sentenceId: to(e.sentenceId), covers: [...new Set(e.covers.map(to))], pieces: e.pieces.map((p) => ({ ...p, id: to(p.id) })) })
    for (const t of records.timing_edits.values()) if (t.bookId === bookId && !stays(t.sentenceId)) rename('timing_edits', t, { ...t, id: timingEditId(bookId, t.audioId, to(t.sentenceId)), sentenceId: to(t.sentenceId) })
    for (const w of records.words.values()) if (w.bookId === bookId && !stays(w.sentenceId)) out.push(put('words', { ...w, sentenceId: to(w.sentenceId) }))
    for (const l of records.lookups.values()) if ('sentenceId' in l.ref && l.ref.bookId === bookId && l.ref.sentenceId && !stays(l.ref.sentenceId)) out.push(put('lookups', { ...l, ref: { ...l.ref, sentenceId: to(l.ref.sentenceId) } }))
    // 先去掉旧的：有的新编号正好是另一条的旧编号
    const kept = new Set(out.map((w) => `${w.collection}/${w.id}`))
    return [...gone.filter((w) => !kept.has(`${w.collection}/${w.id}`)), ...out]
  },
})
