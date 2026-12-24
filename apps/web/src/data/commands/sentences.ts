import { editId, type Piece, piece, timingEditId } from '@yuibook/shared'
import { z } from 'zod'
import type { Write } from '../db/index.ts'
import { carried } from '../explained.ts'
import { type Book, createLibraryBuilder, plainPiece, type Sentence } from '../library.ts'
import { emptyPiece, readPlainText, retokenize, tokenize } from '../text.ts'
import { defineCommand, drop, type PlanContext, put } from './core.ts'

const at = { bookId: z.string(), sentenceId: z.string() }
const bookOf = (c: PlanContext, id: string): Book => {
  const b = c.library.book(id)
  if (!b) throw new Error('book.missing')
  return b
}

/** 这一句里用户自己写的：没有写过的地方是空的，由解释来填。只存这些，重新解释时才分得清哪些不能动 */
function ownOf(c: PlanContext, book: Book, s: Sentence): Piece {
  const mine = c.records.edits.get(editId(book.id, s.group))?.pieces.find((p) => p.id === s.id)
  if (mine) return mine
  const pack = c.content.get(book.id)?.text.find((p) => p.chapter === book.chapters[s.chapter]?.id)
  const source = pack?.sentences.find((x) => x.id === s.id)
  return plainPiece(source ?? s)
}
/** 从第 from 句起，count 句换成 pieces。碰到的几条修改合成一条，记在第一句上 */
export function planReplace(c: PlanContext, book: Book, from: number, count: number, pieces: Piece[]): Write[] {
  const touched = book.sentences.slice(from, from + count)
  const first = touched[0]
  const last = touched.at(-1)
  if (!first || !last) return []
  // 修改只在一章里面，所以只看这一章的正文
  const chapter = book.chapters[first.chapter]
  const all = book.sentences.slice(chapter?.from, (chapter?.from ?? 0) + (chapter?.count ?? 0)).filter((s) => s !== undefined)
  const order =
    c.content
      .get(book.id)
      ?.text.find((p) => p.chapter === chapter?.id)
      ?.sentences.map((s) => s.id) ?? []
  const editAt = (id: string) => c.records.edits.get(editId(book.id, id))
  const lastCover = editAt(last.group)?.covers.at(-1) ?? last.group
  const covers = order.slice(order.indexOf(first.group), order.indexOf(lastCover) + 1)
  const before = all.filter((s) => s.index < from && s.group === first.group)
  const after = all.filter((s) => s.index >= from + count && s.group === last.group)
  const merged = covers.slice(1).flatMap((id) => (editAt(id) ? [drop('edits', editId(book.id, id))] : []))
  return [
    ...merged,
    put('edits', {
      id: editId(book.id, first.group),
      v: 1,
      updatedAt: c.now,
      bookId: book.id,
      sentenceId: first.group,
      covers,
      pieces: [...before.map((s) => ownOf(c, book, s)), ...pieces, ...after.map((s) => ownOf(c, book, s))],
    }),
  ]
}
/** 第一段沿用原来的编号，收藏和进度就还指着它；多出来的接 .2、.3 */
function nameParts(book: Book, id: string, count: number): string[] {
  const used = new Set(book.ids)
  const names = [id]
  for (let n = 2; names.length < count; n++) if (!used.has(`${id}.${n}`)) names.push(`${id}.${n}`)
  return names
}

export const editSentence = defineCommand({
  name: 'sentence.edit',
  description: '改一句的原文、译文、结构和单词解释。原文分成几行，就拆成几句。没有改的不算用户写的，以后还能重新解释',
  input: z.object({ ...at, texts: z.array(z.string().min(1)).min(1), translations: z.array(z.string()), structure: z.string(), words: piece.shape.words }),
  plan(c, x) {
    const book = bookOf(c, x.bookId)
    const i = book.indexOf(x.sentenceId)
    const old = book.sentences[i]
    if (!old) return []
    const own = ownOf(c, book, old)
    const names = nameParts(book, old.id, x.texts.length)
    const lines = (text: string) =>
      text
        .split(/\n+/)
        .filter((l) => l.trim())
        .join('\n')
    // 和现在看到的一样，就是没有动过：留着用户以前写的，不把 AI 写的当成用户写的
    const translations = lines(x.translations.join('\n')) === lines(old.translation) ? (own.translation ? [own.translation] : []) : x.translations
    const structure = x.structure === old.structure ? own.structure : x.structure
    const shown = new Map(old.words.map((w) => [w.at.join(), w.meaning]))
    const mine = new Map(own.words.map((w) => [w.at.join(), w]))
    const words = x.words.map((w) => {
      const kept = mine.get(w.at.join())
      return shown.get(w.at.join()) === w.meaning ? { ...w, meaning: kept?.meaning ?? '', note: kept?.note ?? '' } : w
    })
    const matched = translations.length === x.texts.length
    const same = x.texts.length === 1 && x.texts[0] === old.text
    return planReplace(
      c,
      book,
      i,
      1,
      x.texts.map((text, n) => ({
        id: names[n] as string,
        text,
        translation: matched ? (translations[n] ?? '') : n ? '' : translations.join(''),
        structure: n ? '' : structure,
        grammar: n ? [] : own.grammar,
        words: retokenize({ ...own, words }, text, book.lang, c.library),
        // 原文没有变，接过来的解释也还对得上
        ...(same && own.joined ? { joined: own.joined } : {}),
      })),
    )
  },
})

export const mergeSentence = defineCommand({
  name: 'sentence.merge',
  description: '和下一句合并',
  input: z.object(at),
  plan(c, x) {
    const book = bookOf(c, x.bookId)
    const i = book.indexOf(x.sentenceId)
    const a = book.sentences[i]
    const b = book.sentences[i + 1]
    // 不跨章合并
    if (!a || !b || a.chapter !== b.chapter) return []
    const shift = a.text.length + book.lang.space.length
    const moved = <T extends { at: [number, number] }>(list: readonly T[]): T[] => list.map((w) => ({ ...w, at: [w.at[0] + shift, w.at[1] + shift] }))
    const [mineA, mineB] = [ownOf(c, book, a), ownOf(c, book, b)]
    // 两边都有译文才接起来，不然只有半句，还不如重新查
    const [had, next] = [carried(a), carried(b)]
    const wrote = !!(mineA.translation || mineB.translation) && !!had && !!next
    return planReplace(c, book, i, 2, [
      {
        id: a.id,
        text: a.text + book.lang.space + b.text,
        translation: wrote ? had.translation + next.translation : '',
        structure: mineA.structure + mineB.structure,
        grammar: [...mineA.grammar, ...mineB.grammar.filter((g) => !mineA.grammar.some((h) => h.id === g.id))],
        words: [...mineA.words, ...moved(mineB.words)],
        ...(had && next
          ? {
              joined: {
                translation: had.translation + next.translation,
                structure: had.structure + next.structure,
                words: [...had.words, ...moved(next.words)],
                phrases: [...had.phrases, ...moved(next.phrases)],
                grammar: [...had.grammar, ...next.grammar.filter((g) => !had.grammar.some((h) => h.id === g.id))],
              },
            }
          : {}),
      },
    ])
  },
})

export const deleteSentence = defineCommand({
  name: 'sentence.delete',
  description: '删除一句。收藏过的内容不受影响',
  input: z.object(at),
  plan(c, x) {
    const book = bookOf(c, x.bookId)
    const i = book.indexOf(x.sentenceId)
    if (i < 0 || book.sentences.length < 2) return []
    return planReplace(c, book, i, 1, [])
  },
})

/** 两份句子里相同的部分对起来，返回每一处不同：旧的从哪里起几句，换成哪几句 */
export function diffLines(old: string[], next: string[]): { from: number; count: number; lines: string[] }[] {
  const n = old.length
  const m = next.length
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const row = best[i] as Uint16Array
      const below = best[i + 1] as Uint16Array
      row[j] = old[i] === next[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0)
    }
  const out: { from: number; count: number; lines: string[] }[] = []
  let i = 0
  let j = 0
  let open: { from: number; count: number; lines: string[] } | null = null
  while (i < n || j < m) {
    if (i < n && j < m && old[i] === next[j]) {
      open = null
      i++
      j++
      continue
    }
    if (!open) {
      open = { from: i, count: 0, lines: [] }
      out.push(open)
    }
    if (j >= m || (i < n && (best[i + 1]?.[j] ?? 0) >= (best[i]?.[j + 1] ?? 0))) {
      open.count++
      i++
    } else {
      open.lines.push(next[j] as string)
      j++
    }
  }
  return out
}

export const rewriteBook = defineCommand({
  name: 'book.rewrite',
  description: '改一本书的全文。没改到的句子，译文、笔记和收藏都留着',
  input: z.object({ bookId: z.string(), text: z.string() }),
  plan(c, x) {
    const book = bookOf(c, x.bookId)
    const old = book.sentences.filter((s) => s !== undefined)
    // 只改得了全部读进来的书
    if (old.length !== book.sentences.length) return []
    const lines = readPlainText(x.text, book.lang, c.library).map((s) => s.text)
    if (!lines.length) return []
    // 从后往前换，前面的位置不会跟着动；几处改动可能落在同一条修改上，所以一处处地叠
    let state = { records: c.records, library: c.library }
    const writes = new Map<string, Write>()
    for (const hunk of diffLines(
      old.map((s) => s.text),
      lines,
    ).reverse()) {
      let { from, count } = hunk
      let texts = hunk.lines
      const now = state.library.book(book.id) as Book
      // 纯粹插入的，接在前一句（开头就接后一句）那一条上
      if (count === 0) {
        const anchor = now.sentences[from ? from - 1 : 0]
        if (!anchor) continue
        texts = from ? [anchor.text, ...texts] : [...texts, anchor.text]
        from = from ? from - 1 : 0
        count = 1
      }
      const olds = now.sentences.slice(from, from + count).filter((s) => s !== undefined)
      const base = olds[0]
      if (!base) continue
      const names = nameParts(now, base.id, texts.length)
      const pieces = texts.map((text, n) => {
        const kept = olds.find((o) => o.text === text)
        const id = names[n] as string
        if (kept?.id === id) return ownOf({ ...c, ...state }, now, kept)
        // 换了编号，存着的解释就对不上了，所以一起带走
        const joined = kept && carried(kept)
        return kept ? { ...ownOf({ ...c, ...state }, now, kept), id, ...(joined ? { joined } : {}) } : emptyPiece(id, text, tokenize(text, book.lang, c.library))
      })
      for (const w of planReplace({ ...c, ...state }, now, from, count, pieces)) {
        writes.set(`${w.collection}/${w.id}`, w)
        const edits = new Map(state.records.edits)
        if (w.collection === 'edits') {
          if (w.record) edits.set(w.id, w.record)
          else edits.delete(w.id)
        }
        state = { ...state, records: { ...state.records, edits } }
      }
      state = { ...state, library: rebuild(c, state.records) }
    }
    return [...writes.values()]
  },
})
const rebuild = (c: PlanContext, records: PlanContext['records']) => createLibraryBuilder()(records, c.content)

export const setTiming = defineCommand({
  name: 'timing.set',
  description: '调一句在录音里的开始时间',
  input: z.object({ ...at, start: z.number().min(0) }),
  plan(c, x) {
    const audioId = bookOf(c, x.bookId).recording?.audio.id
    if (!audioId) return []
    return [put('timing_edits', { id: timingEditId(x.bookId, audioId, x.sentenceId), v: 1, updatedAt: c.now, bookId: x.bookId, audioId, sentenceId: x.sentenceId, start: x.start })]
  },
})
export const resetTiming = defineCommand({
  name: 'timing.reset',
  description: '把这本书每句的时间恢复成自动对齐的结果',
  input: z.object({ bookId: z.string() }),
  plan: (c, x) => [...c.records.timing_edits.values()].filter((t) => t.bookId === x.bookId).map((t) => drop('timing_edits', t.id)),
})
