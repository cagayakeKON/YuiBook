import { type Aside, median, type Row, type Sheet, textOfRow } from './layout.ts'
import { flat } from './pieces.ts'

interface Edge {
  sheet: Sheet
  item: Row | Aside
  edge: 'first' | 'last' | 'top' | 'bottom'
  text: string
  /** 离那一边多远 */
  at: number
  size: number
}

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
const DIGITS = '〇一二三四五六七八九'
function kanjiNumber(text: string): number {
  if (!/[十百千]/.test(text)) return Number([...text].map((c) => DIGITS.indexOf(c)).join(''))
  let total = 0
  let digit = 0
  for (const c of text) {
    const unit = { 十: 10, 百: 100, 千: 1000 }[c]
    if (unit) {
      total += (digit || 1) * unit
      digit = 0
    } else digit = DIGITS.indexOf(c)
  }
  return total + digit
}
/** 只有一个页码的一行：12、- 12 -、xii、十二、12ページ */
export function pageNumber(raw: string): { kind: string; value: number } | null {
  const text = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^[\s\-–—―~〜・·.|()[\]]*(?:page|p\.)?\s*|\s*(?:ページ|頁)?[\s\-–—―~〜・·.|()[\]]*$/g, '')
  if (/^\d{1,4}$/.test(text)) return { kind: 'digits', value: Number(text) }
  if (/^[〇一二三四五六七八九十百千]{1,6}$/.test(text)) return { kind: 'kanji', value: kanjiNumber(text) }
  if (!/^[ivxlcdm]{1,8}$/.test(text)) return null
  const list = [...text].map((c) => ROMAN[c] ?? 0)
  return { kind: 'roman', value: list.reduce((sum, n, i) => sum + (n < (list[i + 1] ?? 0) ? -n : n), 0) }
}
/** 数字不同、别的都一样的算同一种 */
const keyOf = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/[^\p{L}\p{N}#]/gu, '')

const middle = (r: Row) => (r.top + r.bottom) / 2
/** 每一页最靠边、又和正文隔开的一两行 */
function edgesOf(sheet: Sheet): Edge[] {
  const { rows, asides, body, height } = sheet
  const out: Edge[] = asides.map((item) => {
    const top = item.y + item.h / 2 < height / 2
    return { sheet, item, edge: top ? 'top' : 'bottom', text: item.text, at: top ? item.y : height - item.y, size: item.size }
  })
  const steps = rows.slice(1).map((r, i) => middle(r) - middle(rows[i] as Row))
  // 段和段之间也空开的书，要看段里面的行距
  const usual = rows.length > 3 ? ([...steps].sort((a, b) => a - b)[Math.floor(steps.length * 0.3)] ?? 0) : body * 1.8
  const end = sheet.vertical ? sheet.width : height
  const look = (list: Row[], gaps: number[], edge: 'first' | 'last') => {
    const far = (i: number) => (gaps[i] ?? 0) >= Math.max(usual * 1.35, body * 1.5)
    list.slice(0, 2).forEach((item, i) => {
      const text = textOfRow(item)
      // 页码后面还要核对是不是一页加一，字号不同的要在好几页重复，不用离得很远
      const other = item.size < body * 0.92 || pageNumber(text) !== null
      if (rows.length === 1 || far(i) || (i === 0 && (far(1) || other))) out.push({ sheet, item, edge, text, at: edge === 'first' ? item.top : end - item.top, size: item.size })
    })
  }
  look(rows, steps, 'first')
  if (rows.length > 1) look([...rows].reverse(), [...steps].reverse(), 'last')
  return out
}

/**
 * 去掉页眉、页脚和页码。宁可漏掉，不删正文：
 * 要靠边、和正文隔开，而且在好几页的同一个地方重复，或者数字跟着页数一页加一。
 */
export function dropMargins(sheets: Sheet[]): { places: number; letters: number } {
  const edges = sheets.flatMap(edgesOf)
  const pages = new Set(edges.map((e) => e.sheet.page)).size
  const least = pages <= 3 ? Math.max(2, pages) : 3
  const drop = new Set<Edge>()
  const pagesOf = (list: Edge[]) => new Set(list.map((e) => e.sheet.page)).size
  const groupBy = (list: Edge[], key: (e: Edge) => string) => {
    const groups = new Map<string, Edge[]>()
    for (const e of list) groups.set(key(e), [...(groups.get(key(e)) ?? []), e])
    return [...groups.values()]
  }

  const numbered = edges.flatMap((e) => {
    const number = pageNumber(e.text)
    return number ? [{ e, ...number }] : []
  })
  // 一页 PDF 里摆着左右两页书时，一次加二
  for (const step of [1, 2]) {
    const offsets = new Map<string, Edge[]>()
    for (const { e, kind, value } of numbered) {
      const key = `${kind}${value - step * e.sheet.page}`
      offsets.set(key, [...(offsets.get(key) ?? []), e])
    }
    for (const list of offsets.values()) if (pagesOf(list) >= least) for (const e of list) drop.add(e)
  }

  const words = edges.filter((e) => !drop.has(e) && !pageNumber(e.text) && keyOf(e.text) && flat(e.text).length <= 120 && e.size < e.sheet.body * 1.15)
  for (const list of groupBy(words, (e) => `${e.edge}${keyOf(e.text)}`)) {
    const at = median(list.map((e) => e.at))
    const same = list.filter((e) => Math.abs(e.at - at) <= e.sheet.body * 1.5)
    if (pagesOf(same) < least) continue
    // 第一章、第二章各出现一次的是标题。书名重复很多次，或者数字就是页码的才是页眉
    const texts = groupBy(same, (e) => e.text)
    const again = texts.filter((t) => pagesOf(t) >= 2).flat()
    const counted = groupBy(
      same.filter((e) => /\d/.test(e.text.normalize('NFKC'))),
      (e) => String(Number(/\d+/.exec(e.text.normalize('NFKC'))?.[0]) - e.sheet.page),
    ).filter((t) => pagesOf(t) >= least)
    if (again.length >= same.length / 2 || counted.flat().length >= same.length / 2) for (const e of same) drop.add(e)
  }

  // 已经认定是页眉的位置上，偶尔换了一次字的（只有两页的短章的标题）也是页眉
  const slots = groupBy([...drop], (e) => `${e.edge}${Math.round(e.at / 2)}/${Math.round(e.size * 2)}`).filter((list) => pagesOf(list) >= Math.max(least, 3))
  for (const e of words) {
    if (drop.has(e)) continue
    if (slots.some(([s]) => s && s.edge === e.edge && Math.abs(s.at - e.at) <= 2 && Math.abs(s.size - e.size) <= 0.5)) drop.add(e)
  }

  let letters = 0
  const gone = new Set<Row | Aside>()
  for (const { item, text } of drop) {
    if (gone.has(item)) continue
    gone.add(item)
    letters += flat(text).length
  }
  for (const s of sheets) {
    s.rows = s.rows.filter((r) => !gone.has(r))
    s.asides = s.asides.filter((a) => !gone.has(a))
  }
  return { places: gone.size, letters }
}
