import { editId, type Piece, piece, textSentence, timingEditId, tokenHashOf, type Word } from '@yuibook/shared'
import { z } from 'zod'
import type { Write } from '../db/index.ts'
import { boundaries, carried, currentPiece, editLanguages, fill, pieceFor } from '../explained.ts'
import { type Book, createLibraryBuilder, plainPiece, type Sentence } from '../library.ts'
import { emptyPiece, readPlainText, retokenize, tokenize } from '../text.ts'
import { defineCommand, drop, type PlanContext, put } from './core.ts'

const at = { bookId: z.string(), sentenceId: z.string() }
const bookOf = (c: PlanContext, id: string): Book => {
  const b = c.library.book(id)
  if (!b) throw new Error('book.missing')
  return b
}

function sourceOf(c: PlanContext, book: Book, s: Sentence) {
  const pack = c.content.get(book.id)?.text.find((p) => p.chapter === book.chapters[s.chapter]?.id)
  return pack?.sentences.find((x) => x.id === s.id)
}
/** 这一句里用户自己写的。没有写过的地方是空的，由解释来填。 */
function ownOf(c: PlanContext, book: Book, s: Sentence, source = sourceOf(c, book, s)): Piece {
  const mine = c.records.edits.get(editId(book.id, s.group))?.pieces.find((p) => p.id === s.id)
  if (mine) return source ? currentPiece(mine, source) : mine
  return source ? { ...plainPiece(source), sourceTokenHash: source.tokenHash } : plainPiece({ ...s, words: s.cut ?? s.words })
}

/** 重导入只更新仍对应原句的修改，目录未载入正文也能使用合成后的指纹。 */
export const refreshSentenceTokens = defineCommand({
  name: 'sentence.refreshTokens',
  description: '重新分词后，把手改内容叠到新的原句上',
  input: z.object({ bookId: z.string(), sentences: z.array(textSentence) }),
  plan(c, { bookId, sentences }) {
    return sentences.flatMap((s) => {
      const edit = c.records.edits.get(editId(bookId, s.id))
      if (!edit) return []
      const pieces = edit.pieces.map((p) => (p.id === s.id ? currentPiece(p, s) : p))
      return pieces.some((p, i) => p !== edit.pieces[i]) ? [put('edits', { ...edit, pieces })] : []
    })
  },
})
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
      ...editAt(first.group),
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
  input: z.object({
    ...at,
    texts: z.array(z.string().min(1)).min(1),
    translations: z.array(z.string()),
    structure: z.string(),
    words: piece.shape.words,
    // 编辑中别的设备可能切换了母语，按打开编辑器时看到的那一份判断改动。
    from: z.object({ native: z.string(), translation: z.string(), structure: z.string(), words: piece.shape.words }).optional(),
  }),
  plan(c, x) {
    const book = bookOf(c, x.bookId)
    const i = book.indexOf(x.sentenceId)
    const old = book.sentences[i]
    if (!old) return []
    const source = sourceOf(c, book, old)
    const stored = ownOf(c, book, old, source)
    const original = new Map(source?.words.map((w) => [w.at.join(), w]))
    const active = x.from?.native ?? book.record.explainLang
    const seen = x.from ?? old
    const names = nameParts(book, old.id, x.texts.length)
    const lines = (text: string) =>
      text
        .split(/\n+/)
        .filter((l) => l.trim())
        .join('\n')
    // 和打开时看到的一样，就是没有动过：留着用户以前写的，不把 AI 写的当成用户写的。
    const changed = lines(x.translations.join('\n')) !== lines(seen.translation)
    const shown = new Map(seen.words.map((w) => [w.at.join(), w]))
    // 编辑框打开期间也可能换过正文。没有主动改切法时，仅在当前词位上应用手改。
    const unchangedCut = x.words.length === seen.words.length && x.words.every((w, i) => w.at.join() === seen.words[i]?.at.join())
    const entered = new Map(x.words.map((w) => [w.at.join(), w]))
    // 改了 AI 重新切出来的词：那一段改用新的切法存下来，别的词照旧。
    const stays = new Set(stored.words.map((w) => w.at.join()))
    const fields = ['lemma', 'pos', 'reading', 'lemmaReading', 'meaning', 'note'] as const
    const recut = (w: Word) => !stays.has(w.at.join()) && fields.some((field) => shown.get(w.at.join())?.[field] !== w[field])
    const adopted = unchangedCut && x.words.some(recut) ? x.words.map((w): Word => (recut(w) ? { ...w, overrides: { ...w.overrides, at: true } } : w)) : undefined
    // 现在显示的解释是哪种语言的，就只能存到哪种语言下面。编辑时别的设备可能换过语言
    const showing = active === book.record.explainLang ? carried(old) : undefined
    const same = x.texts.length === 1 && x.texts[0] === old.text
    const split = !same && x.texts.join('') === old.text
    let offset = 0
    const parts = x.texts.map((text, n) => {
      const from = offset
      offset += text.length
      return editLanguages([stored], active, (native) => {
        const own = pieceFor(stored, native)
        const editing = native === active
        const mine = new Map(own.words.map((w) => [w.at.join(), w]))
        const words = (adopted ? boundaries(adopted, own.words) : unchangedCut ? own.words : x.words).map((item): Word => {
          const w = entered.get(item.at.join())
          if (!w) return item
          const kept = mine.get(w.at.join())
          const before = shown.get(w.at.join())
          const meaning = editing && before?.meaning !== w.meaning ? w.meaning : (kept?.meaning ?? '')
          const note = editing && before?.note !== w.note ? w.note : (kept?.note ?? '')
          // AI 换过的原形是解释的一部分，用户没有动这个词就不存，重新解释时才换得掉
          if (!kept || !before) return { ...w, meaning, note, overrides: { at: true } as const }
          const { overrides, ...rest } = kept
          const changed = { ...overrides }
          const base = original.get(w.at.join())
          const word: Word = { ...rest, meaning, note }
          for (const field of ['lemma', 'pos', 'reading', 'lemmaReading'] as const) {
            if (before[field] === w[field]) continue
            if (field === 'pos') word.pos = w.pos
            else if (field === 'lemma') word.lemma = w.lemma
            else if (w[field] !== undefined) word[field] = w[field]
            else delete word[field]
            if (base && base[field] === w[field]) delete changed[field]
            else changed[field] = true
          }
          if (Object.keys(changed).length) word.overrides = changed
          return word
        })
        const translations = editing && changed ? x.translations : [own.translation]
        const structure = editing && x.structure !== seen.structure ? x.structure : own.structure
        const { phrases: wrote, ...rest } = own
        // 切法是各种语言共用的。写给原来那个词的意思和注释，按原文范围留作词组。
        const now = new Set(words.map((w) => w.at.join()))
        const left = adopted ? own.words.flatMap(({ at, meaning, note }) => (!now.has(at.join()) && (meaning || note) ? [{ at, meaning, ...(note && { note }) }] : [])) : []
        const phrases = left.length ? [...(wrote ?? []), ...left] : wrote
        // 切法变了，按指纹存的解释就对不上了，所以一起带走，不用再花钱问一次。已经照着存下的那几段不用再带。
        const kept = editing && same && adopted ? showing : undefined
        const recuts = kept?.recuts?.filter((r) => !r.words.every((w) => now.has(w.at.join())))
        const joined = kept ? { ...kept, recuts: recuts?.length ? recuts : undefined, tokenHash: tokenHashOf(words), ...(old.explained === 'part' && { part: true as const }) } : own.joined
        // 完整切开的词可以直接平移，包括拆成三行以上时的中间几行。
        const intact = split && !words.some(({ at: [a, b] }) => (a < from && b > from) || (a < offset && b > offset))
        const inPart = <T extends { at: [number, number] }>(list: T[]) => list.filter((w) => w.at[0] >= from && w.at[1] <= offset).map((w) => ({ ...w, at: [w.at[0] - from, w.at[1] - from] as [number, number] }))
        return {
          ...rest,
          id: names[n] as string,
          text,
          translation: translations.length === x.texts.length ? (translations[n] ?? '') : n ? '' : translations.join(''),
          structure: n ? '' : structure,
          grammar: n ? [] : own.grammar,
          words: intact ? inPart(words) : retokenize({ ...own, words }, text, book.lang, c.library),
          ...(phrases && (same || split) && { phrases: same ? phrases : inPart(phrases) }),
          ...(same && joined && { joined }),
        }
      })
    })
    return planReplace(c, book, i, 1, parts)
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
    const tokenHash = tokenHashOf([...mineA.words, ...moved(mineB.words)])
    const active = book.record.explainLang
    const merged = editLanguages([mineA, mineB], active, (native) => {
      const left = pieceFor(mineA, native)
      const right = pieceFor(mineB, native)
      // 只把这次能看到的 AI 解释接过来。其他语言只能用自己写的或以前合句时留下的。
      const previous = (p: Piece) => carried(p.joined ? fill(p, p.joined, undefined, c.library.recut) : p)
      const had = native === active ? carried(a) : previous(left)
      const next = native === active ? carried(b) : previous(right)
      const wrote = !!(left.translation || right.translation)
      const { joined: _, phrases: _phrases, sourceTokenHash: _source, ...rest } = left
      return {
        ...rest,
        tokenHash,
        text: a.text + book.lang.space + b.text,
        translation: wrote && had && next ? had.translation + next.translation : native === active ? '' : left.translation + right.translation,
        structure: left.structure + right.structure,
        grammar: [...left.grammar, ...right.grammar.filter((g) => !left.grammar.some((h) => h.id === g.id))],
        words: [...left.words, ...moved(right.words)],
        ...((left.phrases || right.phrases) && { phrases: [...(left.phrases ?? []), ...moved(right.phrases ?? [])] }),
        ...(had &&
          next && {
            joined: {
              tokenHash,
              translation: had.translation + next.translation,
              structure: had.structure + next.structure,
              words: [...had.words, ...moved(next.words)],
              phrases: [...had.phrases, ...moved(next.phrases)],
              grammar: [...had.grammar, ...next.grammar.filter((g) => !had.grammar.some((h) => h.id === g.id))],
              ...((had.fixes || next.fixes) && { fixes: [...(had.fixes ?? []), ...moved(next.fixes ?? [])] }),
              ...((had.recuts || next.recuts) && { recuts: [...(had.recuts ?? []), ...moved(next.recuts ?? []).map((r) => ({ ...r, words: moved(r.words) }))] }),
            },
          }),
      }
    })
    return planReplace(c, book, i, 2, [merged])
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
        if (!kept) return emptyPiece(id, text, tokenize(text, book.lang, c.library))
        const stored = ownOf({ ...c, ...state }, now, kept)
        return editLanguages([stored], now.record.explainLang, (native) => ({ ...pieceFor(stored, native), id, ...(joined && native === now.record.explainLang && { joined: { ...joined, tokenHash: stored.tokenHash } }) }))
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
const rebuild = (c: PlanContext, records: PlanContext['records']) => createLibraryBuilder()(records, c.content, c.library.recut)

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
/** 与恢复按钮共用同一范围。换录音后不能删掉其他版本的校对。 */
export const timingChanges = (records: PlanContext['records'], bookId: string, audioId: string, sentenceId?: string) => [...records.timing_edits.values()].filter((t) => t.bookId === bookId && t.audioId === audioId && (sentenceId === undefined || t.sentenceId === sentenceId))

export const resetTiming = defineCommand({
  name: 'timing.reset',
  description: '恢复当前录音的本句或全书时间',
  input: z.object({ bookId: z.string(), audioId: z.string().optional(), sentenceId: z.string().optional() }),
  plan(c, x) {
    const audioId = bookOf(c, x.bookId).recording?.audio.id
    if (!audioId || (x.audioId !== undefined && x.audioId !== audioId)) return []
    return timingChanges(c.records, x.bookId, audioId, x.sentenceId).map((t) => drop('timing_edits', t.id))
  },
})
