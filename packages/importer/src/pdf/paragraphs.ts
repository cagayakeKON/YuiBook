import { BREAK } from '../txt.ts'
import type { Block, Mark, TextBlock } from '../types.ts'
import { bodySize, type Column, type Line, median, type Spent } from './layout.ts'
import { flat, isWide, lastOf } from './pieces.ts'
import type { PdfPicture } from './types.ts'

/** 这一段从哪里开始，找章节用 */
export interface Place {
  /** 第几页，从 0 开始 */
  page: number
  /** 离这一页上边多远 */
  y: number
  size: number
  /** 在一页、一栏的开头，或者和上一段之间空开了 */
  apart: boolean
}
/** 一张图，在它那一栏里 */
interface Shown {
  picture: PdfPicture
  line: Line
  column: Column
}
/** 一行，和它那一栏的左右边、行距 */
interface Placed {
  picture?: undefined
  line: Line
  from: number
  to: number
  pitch: number
  column: Column
}

const FINISHED = /[。．.！？!?」』）)］\]】〉》…―—”"’:：♪☆★♡]$/
const OPENS = /^[「『（〈《【]/
/** 阅读器里正文大约多大，单位是像素 */
const SCREEN = 18
/** 目录里的一行：标题、一串点、页码 */
export const LEADER = /[.…‥・·]{3,}\s*[\divxlc０-９〇一二三四五六七八九十百]*$/i
const middle = (l: Line) => (l.top + l.bottom) / 2

/**
 * 很多行都从这里开始，或到这里为止。偶尔有一行伸出去的不算。
 * 排好序以后，附近有几行用两头一起往后挪的办法数，行再多也只走一遍。
 */
export function common(list: readonly number[], size: number, edge: 'from' | 'to'): number {
  const sign = edge === 'from' ? 1 : -1
  const near = size * (edge === 'from' ? 0.3 : 0.6)
  const least = Math.max(2, list.length * 0.12)
  const sorted = Float64Array.from(list, (v) => v * sign).sort()
  let [low, high] = [0, 0]
  for (const v of sorted) {
    while (v - (sorted[low] ?? v) > near) low++
    while (high < sorted.length && (sorted[high] ?? v) - v <= near) high++
    if (high - low >= least) return v * sign
  }
  return (sorted[0] ?? 0) * sign
}
const edgesOf = (lines: readonly Line[], body: number) => ({
  from: common(
    lines.map((l) => l.from),
    body,
    'from',
  ),
  to: common(
    lines.map((l) => l.to),
    body,
    'to',
  ),
})

/** 文字绕着图排时，旁边那几行的边不是这一栏的边 */
function besides(lines: readonly Line[], pictures: readonly Line[], body: number): Map<Line, { from?: number; to?: number }> {
  const out = new Map<Line, { from?: number; to?: number }>()
  for (const p of pictures) {
    // 图的四周还空着一点，刚过图边的那一行也还是窄的
    const near = lines.filter((l) => middle(l) > p.top - body && middle(l) < p.bottom + body * 1.2)
    const before = near.filter((l) => l.from >= p.to - body * 0.5)
    const after = near.filter((l) => l.to <= p.from + body * 0.5)
    const from = before.length ? edgesOf(before, body).from : 0
    const to = after.length ? edgesOf(after, body).to : 0
    for (const l of before) out.set(l, { ...out.get(l), from })
    for (const l of after) out.set(l, { ...out.get(l), to })
  }
  return out
}

/** 一栏一栏往下，每一行配上它的边和行距。图留在原来的位置上 */
function place(columns: Column[], body: number): (Placed | Shown)[] {
  const keyOf = ({ side, lines }: Column) => `${lines[0]?.vertical}${(lines[0]?.page ?? 0) % 2}${side}`
  const usualLines = ({ lines }: Column) => {
    const text = lines.filter((l) => !l.picture)
    const list = text.filter((l) => !l.alone && Math.abs(l.size - body) < body * 0.12)
    return list.length ? list : text
  }
  const own = columns.map((column) => ({ column, key: keyOf(column), lines: usualLines(column) }))
  const groups = new Map<string, Line[]>()
  for (const { key, lines } of own) {
    const group = groups.get(key)
    if (group) for (const l of lines) group.push(l)
    else groups.set(key, [...lines])
  }
  const edges = new Map([...groups].map(([key, lines]) => [key, edgesOf(lines, body)]))
  const steps = (lines: Line[]) => lines.slice(1).map((l, i) => middle(l) - middle(lines[i] as Line))
  const usual = median(own.flatMap(({ lines }) => steps(lines))) || body * 1.7
  return own.flatMap(({ column, key, lines }) => {
    const mine = edgesOf(lines, body)
    const all = edges.get(key) ?? mine
    // 只有几行短句的一页，看不出版心有多宽，照别的页。版心挪了位置的页看自己
    const near = mine.from >= all.from - body * 0.4 && mine.from <= all.from + body * 2.5 && mine.to <= all.to + body
    const { from, to } = near ? all : mine
    const pitch = (lines.length > 3 && median(steps(lines))) || usual
    const pictures = column.lines.filter((l) => l.picture)
    const narrow = pictures.length ? besides(lines, pictures, body) : null
    return column.lines.map((line) => (line.picture ? { picture: line.picture, line, column } : { line, from, to, ...narrow?.get(line), pitch, column }))
  })
}

/** 下一行开头的那个字或词，上一行放得下就不会换到下一行 */
function needs({ text, marks }: Line, size: number): number {
  if (!isWide(text)) return size * ((/^\S+/.exec(text)?.[0].length ?? 0) * 0.58 + 0.5)
  // 带注音的词不从中间断开。后面跟着句号、小字的也不断开
  const word = marks.find((m) => m.type === 'ruby' && m.at[0] === 0)?.at[1] ?? 1
  const after = /^[、。，．」』）！？ー…ぁぃぅぇぉっゃゅょァィゥェォッャュョ]+/.exec(text.slice(word))?.[0].length ?? 0
  return size * (word + Math.min(after, 2) + 0.6)
}
const unclosed = (text: string) => (text.match(/[「『（]/g)?.length ?? 0) > (text.match(/[」』）]/g)?.length ?? 0)

/** 这一行是不是新的一段 */
function begins(prev: Placed, next: Placed, after: Placed | undefined, first: boolean, indents: boolean, torn: ReadonlySet<number>): boolean {
  const [a, b] = [prev.line, next.line]
  const em = b.size
  // 中间隔着打不开、读不出、空白或只有图的页，不知道少了什么，不能接
  if (a.page !== b.page && (b.page - a.page > 1 || torn.has(a.page) || torn.has(b.page))) return true
  if (a.alone || b.alone || Math.abs(Math.log(a.size / b.size)) > 0.1) return true
  if ([a, b].some((l) => BREAK.test(l.text) || LEADER.test(l.text))) return true
  const same = prev.column === next.column
  if (same && middle(b) - middle(a) > next.pitch * 1.45) return true
  const cjk = isWide(b.text) || isWide(lastOf(a.text))
  const ended = FINISHED.test(a.text)
  const indent = b.from - next.from
  // 和上一行比，往里缩了多少。换了一栏，或者绕着图排，就各自和自己的边比
  const lead = same && prev.from === next.from ? b.from - a.from : indent - (a.from - prev.from)
  if (!same && !ended && /^\p{Ll}/u.test(b.text) && lead < em) return false
  if (prev.to - a.to > needs(b, em)) return true
  if (lead > em * 0.5) {
    // 有的日语书把对话的第二行往里缩一格
    return !(cjk && first && !ended && lead < em * 1.5 && unclosed(a.text))
  }
  if (indent > em * 0.5 && lead >= em * -0.5) {
    // 整段都缩进的引文，或者一连几段都只有一行
    if (!first) return false
    return ended || (after?.column === next.column && after.line.from < b.from - em * 0.5)
  }
  if (lead < em * -0.5 && !first) return true
  if (cjk && ended && OPENS.test(b.text)) return true
  return !same && ended && !indents
}

/** 行末的连字号是断词用的，还是这个词本来就有 */
function hyphens(lines: Line[]): (left: string, right: string) => boolean {
  const whole = new Set<string>()
  const compound = new Set<string>()
  const parts = new Set<string>()
  let cut = false
  for (const { text } of lines) {
    if (isWide(text)) continue
    // 被断开的前后两半不是词
    const list = [...text.toLowerCase().matchAll(/\p{L}+(?:[-‐]\p{L}+)*/gu)].map(([word]) => word.replaceAll('‐', '-')).slice(cut ? 1 : 0)
    cut = /\p{L}[-‐]$/u.test(text)
    if (cut) list.pop()
    for (const word of list) {
      ;(word.includes('-') ? compound : whole).add(word)
      if (word.includes('-')) for (const part of word.split('-')) parts.add(part)
    }
  }
  const first = /^(?:self|well|ill|half|ex|all|quasi|vice|great|good|old|high|low|long|short|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)$/
  const ending = /^(?:ish|ing|en|er|est|ed|ness|age|ly|less|ful|hood|ship|wards?)$/
  return (left, right) => {
    const [a = '', b] = [left.toLowerCase().split(/[-‐]/).at(-1), right.toLowerCase()]
    // self-ad-dressed：前面已经有一个连字号，别处见过 addressed 才接上
    if (/[-‐]/.test(left)) return !whole.has(a + b) && !parts.has(a + b)
    if (compound.has(`${a}-${b}`)) return true
    // ex-husband 要留，ex-ample 要接上：后半截自己也是书里的一个词才留
    return !whole.has(a + b) && first.test(a) && !ending.test(b) && (a !== 'ex' || whole.has(b))
  }
}

/** 正在一行一行接起来的一段。断词只看末尾，不回头扫整段，段落再长也不会越接越慢 */
interface Growing {
  parts: string[]
  length: number
  marks: Mark[]
  tail: string
  lines: Placed[]
  /** 这一段上面的那一行 */
  above: Placed | undefined
}
/** 看末尾这么多个字，够装下任何一个词 */
const TAIL = 200
const start = (next: Placed, above: Placed | undefined): Growing => ({ parts: [next.line.text], length: next.line.text.length, marks: [...next.line.marks], tail: next.line.text.slice(-TAIL), lines: [next], above })
function append(now: Growing, next: Placed, keeps: ReturnType<typeof hyphens>, used: Spent): void {
  const { text, marks } = next.line
  const { tail } = now
  let glue = ' '
  let cut = false
  const broken = /[-‐]$/.test(tail) ? /(\p{L}+(?:[-‐]\p{L}+)*)[-‐]$/u.exec(tail)?.[1] : undefined
  const word = /^\p{L}+/u.exec(text)?.[0]
  if (tail.endsWith('\u00ad')) {
    glue = ''
    cut = true
  } else if (broken && word && !isWide(word)) {
    glue = ''
    cut = /^\p{Ll}/u.test(word) && !keeps(broken, word)
  } else if (/[—–]$|\d[-‐]$/.test(tail) || /^[—–]/.test(text) || isWide(lastOf(tail)) || isWide(text)) glue = ''
  if (cut) {
    now.parts.push((now.parts.pop() ?? '').slice(0, -1))
    now.length--
    used.letters++
  }
  const by = now.length + glue.length
  now.parts.push(glue + text)
  now.length = by + text.length
  now.tail = ((cut ? tail.slice(0, -1) : tail) + glue + text).slice(-TAIL)
  for (const m of marks) now.marks.push({ ...m, at: [m.at[0] + by, m.at[1] + by] })
  now.lines.push(next)
}

/**
 * 一行一行的字接成一段一段。相邻的页、跨栏的也接，中间有图或缺页时不接。
 * torn：整页认不出字的页，从 0 开始数。
 */
export function paragraphsOf(columns: Column[], reflow: boolean, used: Spent, torn: ReadonlySet<number> = new Set()): { blocks: Block[]; places: Place[] } {
  const all = columns.flatMap((c) => c.lines.filter((l) => !l.picture))
  const body = bodySize(all)
  const flow = place(columns, body)
  const lines = flow.filter((f): f is Placed => !f.picture)
  const keeps = hyphens(all)
  const indents = lines.filter((l) => l.line.from - l.from > body * 0.5 && l.line.from - l.from < body * 4).length >= lines.length * 0.05
  const blocks: Block[] = []
  const places: Place[] = []
  let now: Growing | null = null
  /** 旁边排着字的图，等这一段完了再放，不把一段话切开 */
  let beside: Shown[] = []
  const add = (block: Block, { page, y, size }: Line, apart = true) => {
    blocks.push(block)
    places.push({ page, y, size, apart })
  }
  const show = ({ picture: p, line }: Shown) => {
    // 整页的图用画出来的大小。夹在段落中间的，和正文的字保持印在纸上时的比例
    const k = Math.min(2.4, Math.max(1.2, SCREEN / body))
    const [width, height] = p.whole ? [p.width, p.height] : [p.w * k, p.h * k].map(Math.round)
    add({ type: 'image', file: p.file, size: p.whole ? 'page' : 'small', width: width ?? 0, height: height ?? 0, alt: '' }, line)
  }
  const close = () => {
    if (now) {
      const { lines: own, marks, above } = now
      const [head] = own as [Placed]
      const text = now.parts.join('')
      if (BREAK.test(text)) {
        used.letters += flat(text).length
        if (blocks.at(-1)?.type !== 'break') add({ type: 'break' }, head.line)
      } else if (text) {
        const heading = own.every((l) => l.line.size >= body * 1.15) && own.length <= 3 && flat(text).length <= 80 && !/[。、,]$/.test(text) && /[\p{L}\p{N}]/u.test(text)
        const block: TextBlock = { type: 'text', style: heading ? 'heading' : 'body', text, marks, indented: head.line.from - head.from > body * 0.5, page: head.line.page + 1 }
        add(block, head.line, above?.column !== head.column || middle(head.line) - middle(above.line) > head.pitch * 1.45)
      }
      now = null
    }
    beside.forEach(show)
    beside = []
  }
  let prev: Placed | undefined
  let waiting: Shown[] = []
  let n = 0
  for (const next of flow) {
    if (next.picture) {
      const after = lines[n]
      if (after?.column === next.column && !next.line.over && middle(after.line) < next.line.bottom) waiting.push(next)
      else {
        // 图把上下文隔开了，前后不接成一段
        close()
        show(next)
        prev = undefined
      }
      continue
    }
    const after = lines[++n]
    if (now && prev && reflow && !begins(prev, next, after, now.lines.length === 1, indents, torn)) {
      append(now, next, keeps, used)
      beside.push(...waiting)
    } else {
      close()
      // 空出两行以上是场景分隔
      if (prev && prev.column === next.column && !prev.line.alone && middle(next.line) - middle(prev.line) > next.pitch * 2.7 && Math.max(prev.line.size, next.line.size) < body * 1.15 && blocks.at(-1)?.type !== 'break') add({ type: 'break' }, next.line)
      waiting.forEach(show)
      now = start(next, prev)
    }
    waiting = []
    prev = next
  }
  close()
  return { blocks, places }
}
