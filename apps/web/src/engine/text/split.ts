import type { Block, Chapter, Mark } from '@yuibook/importer'
import type { Language } from '@yuibook/languages'
import { type ChapterKind, chapterId, sentenceId, type TextBlock, type TextMark } from '@yuibook/shared'

/** 分好句、还没有分词的一章 */
export interface Draft {
  id: string
  title: string
  kind: ChapterKind
  blocks: TextBlock[]
  sentences: DraftSentence[]
}
interface DraftSentence {
  id: string
  paragraph: number
  text: string
  marks: TextMark[]
}
/** 一章太长时切开，免得一次画太多 */
export const MAX_SENTENCES = 1500

/** 原文里 from 到 to 这一截上的注音和强调，位置改成从这一截开始算 */
const cut = (marks: Mark[], from: number, to: number): TextMark[] =>
  marks.flatMap((m) => {
    const start = Math.max(m.at[0], from)
    const end = Math.min(m.at[1], to)
    return start < end ? [{ at: [start - from, end - from] as [number, number], type: m.type, ...(m.value === undefined ? {} : { value: m.value }) }] : []
  })

interface Paragraph {
  block: TextBlock | null
  sentences: Omit<DraftSentence, 'id' | 'paragraph'>[]
}
function readBlock(b: Block, lang: Language): Paragraph[] {
  if (b.type === 'break') return [{ block: { type: 'break' }, sentences: [] }]
  if (b.type === 'image') return [{ block: { type: 'image', file: b.file, size: b.size, width: b.width, height: b.height, alt: b.alt }, sentences: [] }]
  let at = 0
  // 诗的每一行自己是一段；标题是一整句，不切开
  return b.text.split('\n').flatMap((line): Paragraph[] => {
    const start = at
    at += line.length + 1
    const text = line.trim()
    if (!text) return []
    let from = 0
    const parts = b.style === 'heading' ? [text] : lang.sentences(line)
    return [
      {
        block: { type: 'text', paragraph: 0, style: b.style, ...(b.page && { page: b.page }) },
        sentences: parts.map((part) => {
          from = line.indexOf(part, from)
          const place = start + from
          from += part.length
          return { text: part, marks: cut(b.marks, place, place + part.length) }
        }),
      },
    ]
  })
}
/** 从哪里切开最自然：场景分隔、标题前面最好，其次是整页的图，再不行就是一段的开头 */
function rank(p: Paragraph | undefined, before: Paragraph | undefined): number {
  if (before?.block?.type === 'break') return 3
  if (p?.block?.type === 'text' && p.block.style === 'heading') return 3
  return p?.block?.type === 'image' && p.block.size === 'page' ? 2 : 1
}
function parts(paragraphs: Paragraph[], max: number): Paragraph[][] {
  if (!Number.isSafeInteger(max) || max < 1) throw new RangeError('max')
  const total = paragraphs.reduce((n, p) => n + p.sentences.length, 0)
  if (total <= max) return [paragraphs]
  // 单段超限时按整句均分。注音已在分句时换成了句内坐标。
  const list = paragraphs.flatMap((p) => {
    if (p.sentences.length <= max) return [p]
    const count = Math.ceil(p.sentences.length / max)
    const at = (i: number) => Math.floor((p.sentences.length * i) / count)
    return Array.from({ length: count }, (_, i) => ({ ...p, sentences: p.sentences.slice(at(i), at(i + 1)) }))
  })
  const want = total / Math.ceil(total / (max * 0.9))
  const out: Paragraph[][] = []
  let from = 0
  /** 每一段前面有几句 */
  const counts: number[] = []
  let seen = 0
  for (const p of list) {
    counts.push(seen)
    seen += p.sentences.length
  }
  while (from < list.length) {
    const base = counts[from] ?? 0
    if (total - base <= max) break
    let best = -1
    let score = -1
    for (let i = from + 1; i < list.length; i++) {
      const size = (counts[i] ?? 0) - base
      if (size > max) break
      if (size < want * 0.6) continue
      const s = rank(list[i], list[i - 1]) - Math.abs(size - want) / want
      if (s > score) {
        score = s
        best = i
      }
    }
    // 下一段放不下时，即使这一份还很短，也要在有正文的段后切。
    if (best < 0)
      best = Math.max(
        from + 1,
        list.findIndex((_, i) => i > from && (counts[i] ?? 0) - base > 0),
      )
    out.push(list.slice(from, best))
    from = best
  }
  if (from < list.length) out.push(list.slice(from))
  return out
}

/** 书稿的每一章分好句，给每句编号。太长的章切成几份 */
export function draftChapters(chapters: Chapter[], lang: Language, max = MAX_SENTENCES): Draft[] {
  const out: Draft[] = []
  for (const c of chapters) {
    const list = parts(
      c.blocks.flatMap((b) => readBlock(b, lang)),
      max,
    )
    list.forEach((part, n) => {
      const id = chapterId(out.length + 1)
      const draft: Draft = { id, title: list.length > 1 ? `${c.title}（${n + 1}/${list.length}）` : c.title, kind: c.kind, blocks: [], sentences: [] }
      let paragraph = 0
      for (const { block, sentences } of part) {
        if (!block) continue
        if (block.type !== 'text') {
          draft.blocks.push(block)
          continue
        }
        paragraph++
        draft.blocks.push({ ...block, paragraph })
        for (const s of sentences) draft.sentences.push({ id: sentenceId(id, draft.sentences.length + 1), paragraph, ...s })
      }
      out.push(draft)
    })
  }
  return out
}
