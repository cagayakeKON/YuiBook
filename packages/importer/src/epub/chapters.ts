import type { Block, Chapter, ChapterKind, Manuscript, TextBlock } from '../types.ts'
import type { Page } from './page.ts'
import type { TocEntry } from './toc.ts'

export interface Leaf extends Page {
  path: string
  linear: boolean
}
export interface Cut {
  page: number
  block: number
  title: string
  depth: number
}
type Outline = Manuscript['outline']

export const flat = (text: string): string => text.replace(/[\s\u3000]/g, '')
export const lengthOf = (blocks: Block[]): number => blocks.reduce((n, b) => n + (b.type === 'text' ? flat(b.text).length : 0), 0)

const NUMBER = '[〇一二三四五六七八九十百千\\d０-９]+'
/** 看起来像章节的名字 */
const CHAPTER = new RegExp(
  `^(?:第${NUMBER}[章話部編篇回幕節巻夜]|[①-⑳㉑-㊿]|${NUMBER}(?:[\\s\\u3000.、．]|$)|プロローグ|エピローグ|序章|終章|最終章|序幕|終幕|幕間|間章|断章|まえがき|はじめに|あとがき|おわりに|(?:chapter|part|book|act|letter|volume)\\s+[\\divxlc]+\\b|(?:chapter|part)\\s+\\p{L}+|prologue|epilogue|introduction|preface|foreword|afterword|interlude|[ivxlc]+\\.?$)`,
  'iu',
)
/** 版权页、作者介绍、广告 */
const EXTRA =
  /^(?:表紙|裏表紙|口絵|扉|目次|もくじ|奥付|奥附|著作権|権利|版権|広告|(?:著者|作者|イラストレーター).{0,3}(?:紹介|プロフィール|略歴)|電子版.{0,6}(?:奥付|について)|cover|title ?page|half ?title|(?:table of )?contents|copyright|uncopyright|colophon|imprint|dedication|epigraph|about the (?:author|publisher|illustrator)|also by|other books|advertisement|index|(?:end)?notes|.*project gutenberg)/i
const EXTRA_TYPE = /\b(?:cover|titlepage|halftitlepage|toc|landmarks|loi|lot|copyright-page|colophon|imprint|imprimatur|dedication|index|endnotes|footnotes|rearnotes)\b/

/** 没有标题标签的书，标题只是一行短的字 */
export const looksLikeTitle = (b: Block | undefined): boolean => b?.type === 'text' && b.text.length <= 40 && !/[。！？!?」』…]$/.test(b.text.replace(/\.$/, '')) && CHAPTER.test(b.text)

/** 目录里的一条指到第几页的第几块。指到别处的不要 */
function locate(entries: TocEntry[], leaves: Leaf[]): Cut[] {
  return entries.flatMap((e) => {
    const page = leaves.findIndex((l) => l.linear && l.path === e.path)
    const leaf = leaves[page]
    if (!leaf) return []
    const block = (e.id && leaf.ids.get(e.id)) || 0
    return [block >= leaf.blocks.length && leaf.blocks.length ? { page: page + 1, block: 0, title: e.title, depth: e.depth } : { page, block, title: e.title, depth: e.depth }]
  })
}

export interface Section extends Cut {
  blocks: Block[]
  types: string
}
/** 从一条到下一条之前，中间的页全部接起来 */
export function slice(cuts: Cut[], leaves: Pick<Leaf, 'blocks' | 'linear' | 'types'>[]): Section[] {
  const sorted = cuts.map((c, i) => ({ ...c, i })).sort((a, b) => a.page - b.page || a.block - b.block || a.i - b.i)
  const starts: Cut[] = []
  for (const c of sorted) {
    const last = starts.at(-1)
    if (last && last.page === c.page && last.block === c.block) {
      // 部和章在同一个位置，标题接在一起
      if (!last.title.includes(c.title)) last.title = `${last.title}\u3000${c.title}`
    } else starts.push({ ...c })
  }
  const head = starts[0]
  if (!head || head.page > 0 || head.block > 0) starts.unshift({ page: 0, block: 0, title: '', depth: 1 })
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? { page: leaves.length, block: 0 }
    const blocks: Block[] = []
    for (let p = start.page; p <= Math.min(end.page, leaves.length - 1); p++) {
      const leaf = leaves[p]
      if (!leaf?.linear) continue
      const part = leaf.blocks.slice(p === start.page ? start.block : 0, p === end.page ? end.block : undefined)
      join(blocks, part)
    }
    return { ...start, blocks, types: leaves[start.page]?.types ?? '' }
  })
}

const FINISHED = /[。．.！？!?」』）)］\]】〉》…―—“”"'’：:♪☆★♡〜~]$/
const isBody = (b: Block | undefined): b is TextBlock => b?.type === 'text' && b.style === 'body'
/** 日语看有没有句末标点和段首的空格；英语还要看下一页是不是小写开头 */
function halved(last: TextBlock, first: TextBlock): boolean {
  if (last.text.length < 12 || FINISHED.test(last.text) || first.indented || looksLikeTitle(last) || looksLikeTitle(first)) return false
  return /[\u3040-\u30ff\u3400-\u9fff、]$/.test(last.text) ? !/^[「『（【〈《“]/.test(first.text) : /^\p{Ll}/u.test(first.text)
}
/** 一段话被切在两页里，中间可能还隔着一张插图：接回去，图放到后面 */
function join(blocks: Block[], next: Block[]): void {
  let i = blocks.length - 1
  while (blocks[i]?.type === 'image') i--
  const last = blocks[i]
  const first = next[0]
  if (!isBody(last) || !isBody(first) || !halved(last, first)) {
    blocks.push(...next)
    return
  }
  const glue = /[\u3000-\u9fff]$/.test(last.text) ? '' : ' '
  const by = last.text.length + glue.length
  blocks[i] = { ...last, text: last.text + glue + first.text, marks: [...last.marks, ...first.marks.map((m) => ({ ...m, at: [m.at[0] + by, m.at[1] + by] as [number, number] }))] }
  blocks.push(...next.slice(1))
}

/** 目录可不可靠：至少分成两份，而且没有哪一份占了几乎整本书 */
export function reliable(sections: Section[]): boolean {
  const sizes = sections.map((s) => lengthOf(s.blocks))
  const total = sizes.reduce((a, b) => a + b, 0)
  return sections.filter((s) => s.blocks.length).length >= 2 && (total < 20_000 || Math.max(...sizes) < total * 0.9)
}

function headingCuts(leaves: Leaf[]): Cut[] {
  const all = leaves.flatMap((l, page) => (l.linear ? l.headings.map((h) => ({ page, block: h.at, title: h.title, depth: h.level })) : []))
  const level = [1, 2, 3].find((n) => all.filter((h) => h.depth === n).length >= 2)
  return level ? all.filter((h) => h.depth <= level).map((h) => ({ ...h, depth: 1 })) : []
}
const titleCuts = (leaves: Leaf[]): Cut[] => leaves.flatMap((l, page) => (l.linear ? l.blocks.flatMap((b, block) => (b.type === 'text' && looksLikeTitle(b) ? [{ page, block, title: b.text, depth: 1 }] : [])) : []))
const fileCuts = (leaves: Leaf[]): Cut[] =>
  leaves.flatMap((l, page) => {
    const first = l.blocks.find((b) => b.type === 'text')
    if (!l.linear || !first) return []
    return [{ page, block: 0, title: first.text.length <= 30 && !/[。！？!?」』.…]$/.test(first.text) ? first.text : '', depth: 1 }]
  })

export function assemble(leaves: Leaf[], toc: { nav: TocEntry[]; ncx: TocEntry[]; printed: TocEntry[] }): { chapters: Chapter[]; outline: Outline } {
  const shallow = (list: TocEntry[]) => list.filter((e) => e.depth <= 2)
  const sources: [Outline, () => Cut[]][] = [
    ['nav', () => locate(shallow(toc.nav), leaves)],
    ['ncx', () => locate(shallow(toc.ncx), leaves)],
    ['printed', () => locate(toc.printed, leaves)],
    ['headings', () => headingCuts(leaves)],
    ['titles', () => titleCuts(leaves)],
    ['files', () => fileCuts(leaves)],
  ]
  let best: { outline: Outline; sections: Section[] } | null = null
  for (const [outline, cuts] of sources) {
    // 很短的书只有一条目录是正常的，不用按文件拆开
    if (outline === 'files' && best && best.sections.reduce((n, s) => n + lengthOf(s.blocks), 0) < 20_000) break
    const list = cuts()
    if (!list.length) continue
    const sections = slice(list, leaves)
    if (reliable(sections)) {
      best = { outline, sections }
      break
    }
    best ??= { outline, sections }
  }
  const { outline, sections } = best ?? { outline: 'files' as const, sections: slice([], leaves) }
  const chapters = classify(mergeParts(sections)).map(finish)
  const aside = leaves.filter((l) => !l.linear).flatMap((l) => l.blocks)
  if (aside.length) chapters.push(finish({ title: '', kind: 'back', blocks: aside }))
  return { chapters: chapters.filter((c) => c.blocks.length), outline }
}

/** “第一部”自己占一页时，并进后面的第一章 */
export function mergeParts(sections: Section[]): Section[] {
  const out: Section[] = []
  for (const s of sections) {
    const last = out.at(-1)
    if (last?.title && s.depth > last.depth && !EXTRA.test(last.title) && lengthOf(last.blocks) <= flat(last.title).length + 40) out[out.length - 1] = { ...s, title: `${last.title}\u3000${s.title}`, blocks: [...last.blocks, ...s.blocks] }
    else out.push(s)
  }
  return out
}

/** 够长的正文之前是前附页；版权页、作者介绍、广告是后附页。后记算正文 */
export function classify(sections: Section[]): Chapter[] {
  const extra = sections.map((s) => EXTRA.test(s.title.trim()) || (!CHAPTER.test(s.title.trim()) && EXTRA_TYPE.test(s.types)))
  const real = sections.map((s, i) => !extra[i] && (lengthOf(s.blocks) >= 300 || CHAPTER.test(s.title.trim())))
  const first = real.indexOf(true)
  if (first < 0) return sections.map((s) => ({ title: s.title, kind: 'body', blocks: s.blocks }))
  const last = real.lastIndexOf(true)
  return sections.map((s, i) => {
    const kind: ChapterKind = i < first ? 'front' : extra[i] || i > last ? 'back' : 'body'
    return { title: s.title, kind, blocks: s.blocks }
  })
}

/** 认出章的标题，去掉开头、结尾和标题后面多余的分隔 */
export function finish(chapter: Chapter): Chapter {
  const blocks = chapter.blocks.map((b) => ({ ...b }))
  const title = flat(chapter.title)
  const heading = blocks.slice(0, 6).find((b): b is TextBlock => b.type === 'text' && flat(b.text).length > 0 && (title.endsWith(flat(b.text)) || flat(b.text) === title))
  if (heading && chapter.kind === 'body') {
    heading.style = 'heading'
    heading.marks = heading.marks.filter((m) => m.type !== 'em')
  }
  const out: Block[] = []
  for (const b of blocks) {
    const last = out.at(-1)
    if (b.type === 'break' && (!last || last.type === 'break' || (last.type === 'text' && last.style === 'heading'))) continue
    out.push(b)
  }
  while (out.at(-1)?.type === 'break') out.pop()
  return { ...chapter, blocks: out }
}
