import { BREAK } from '../txt.ts'
import type { Block, Mark, TextBlock } from '../types.ts'
import { bodySize, type Column, type Line, median, type Spent } from './layout.ts'
import { flat, isWide } from './pieces.ts'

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
/** 一行，和它那一栏的左右边、行距 */
interface Placed {
  line: Line
  from: number
  to: number
  pitch: number
  column: Column
}

const FINISHED = /[。．.！？!?」』）)］\]】〉》…―—”"’:：♪☆★♡]$/
const OPENS = /^[「『（〈《【]/
/** 目录里的一行：标题、一串点、页码 */
export const LEADER = /[.…‥・·]{3,}\s*[\divxlc０-９〇一二三四五六七八九十百]*$/i
const middle = (l: Line) => (l.top + l.bottom) / 2
const lastOf = (text: string) => [...text].at(-1) ?? ''

/** 很多行都从这里开始，或到这里为止。偶尔有一行伸出去的不算 */
function common(list: number[], size: number, edge: 'from' | 'to'): number {
  const sorted = [...list].sort((a, b) => (edge === 'from' ? a - b : b - a))
  const least = Math.max(2, list.length * 0.12)
  return sorted.find((v) => sorted.filter((o) => Math.abs(o - v) <= size * (edge === 'from' ? 0.3 : 0.6)).length >= least) ?? sorted[0] ?? 0
}

function place(columns: Column[], body: number): Placed[] {
  const groups = new Map<string, Line[]>()
  const keyOf = ({ side, lines }: Column) => `${lines[0]?.vertical}${(lines[0]?.page ?? 0) % 2}${side}`
  const normal = (lines: Line[]) => {
    const list = lines.filter((l) => !l.alone && Math.abs(l.size - body) < body * 0.12)
    return list.length ? list : lines
  }
  for (const c of columns) groups.set(keyOf(c), [...(groups.get(keyOf(c)) ?? []), ...normal(c.lines)])
  const edges = new Map(
    [...groups].map(([key, lines]) => [
      key,
      {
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
      },
    ]),
  )
  const steps = (lines: Line[]) => lines.slice(1).map((l, i) => middle(l) - middle(lines[i] as Line))
  const usual = median(columns.flatMap((c) => steps(normal(c.lines)))) || body * 1.7
  return columns.flatMap((column) => {
    const lines = normal(column.lines)
    const own = {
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
    }
    const all = edges.get(keyOf(column)) ?? own
    // 只有几行短句的一页，看不出版心有多宽，照别的页。版心挪了位置的页看自己
    const near = own.from >= all.from - body * 0.4 && own.from <= all.from + body * 2.5 && own.to <= all.to + body
    const { from, to } = near ? all : own
    const pitch = lines.length > 3 ? median(steps(lines)) : usual
    return column.lines.map((line) => ({ line, from, to, pitch: pitch || usual, column }))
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
function begins(prev: Placed, next: Placed, after: Placed | undefined, first: boolean, soFar: string, indents: boolean): boolean {
  const [a, b] = [prev.line, next.line]
  const em = b.size
  if (a.alone || b.alone || Math.abs(Math.log(a.size / b.size)) > 0.1) return true
  if ([a, b].some((l) => BREAK.test(l.text) || LEADER.test(l.text))) return true
  const same = prev.column === next.column
  if (same && middle(b) - middle(a) > next.pitch * 1.45) return true
  const cjk = isWide(b.text) || isWide(lastOf(a.text))
  const ended = FINISHED.test(a.text)
  const indent = b.from - next.from
  // 和上一行比，往里缩了多少。换了一栏就各自和自己的边比
  const lead = same ? b.from - a.from : indent - (a.from - prev.from)
  if (!same && !ended && /^\p{Ll}/u.test(b.text) && lead < em) return false
  if (prev.to - a.to > needs(b, em)) return true
  if (lead > em * 0.5) {
    // 有的日语书把对话的第二行往里缩一格
    return !(cjk && first && !ended && lead < em * 1.5 && unclosed(soFar))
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

interface Text {
  text: string
  marks: Mark[]
}
function joinLines(a: Text, b: Text, keeps: ReturnType<typeof hyphens>, used: Spent): Text {
  let left = a.text
  let glue = ' '
  const broken = /(\p{L}+(?:[-‐]\p{L}+)*)[-‐]$/u.exec(left)?.[1]
  const next = /^\p{L}+/u.exec(b.text)?.[0]
  if (left.endsWith('\u00ad')) {
    left = left.slice(0, -1)
    glue = ''
    used.letters++
  } else if (broken && next && !isWide(next)) {
    glue = ''
    if (/^\p{Ll}/u.test(next) && !keeps(broken, next)) {
      left = left.slice(0, -1)
      used.letters++
    }
  } else if (/[—–]$|\d[-‐]$/.test(left) || /^[—–]/.test(b.text) || isWide(lastOf(left)) || isWide(b.text)) glue = ''
  const by = left.length + glue.length
  return { text: left + glue + b.text, marks: [...a.marks, ...b.marks.map((m) => ({ ...m, at: [m.at[0] + by, m.at[1] + by] as [number, number] }))] }
}

/** 一行一行的字接成一段一段。跨页、跨栏的也接 */
export function paragraphsOf(columns: Column[], reflow: boolean, used: Spent): { blocks: Block[]; places: Place[] } {
  const all = columns.flatMap((c) => c.lines)
  const body = bodySize(all)
  const lines = place(columns, body)
  const keeps = hyphens(all)
  const indents = lines.filter((l) => l.line.from - l.from > body * 0.5 && l.line.from - l.from < body * 4).length >= lines.length * 0.05
  const blocks: Block[] = []
  const places: Place[] = []
  let now: { text: Text; lines: Placed[]; prev: Placed | undefined } | null = null
  const add = (block: Block, { line: { page, y, size } }: Placed, apart = true) => {
    blocks.push(block)
    places.push({ page, y, size, apart })
  }
  const close = () => {
    if (!now) return
    const [head] = now.lines as [Placed]
    const { text, marks } = now.text
    if (BREAK.test(text)) {
      used.letters += flat(text).length
      if (blocks.at(-1)?.type !== 'break') add({ type: 'break' }, head)
    } else if (text) {
      const heading = now.lines.every((l) => l.line.size >= body * 1.15) && now.lines.length <= 3 && flat(text).length <= 80 && !/[。、,]$/.test(text) && /[\p{L}\p{N}]/u.test(text)
      const block: TextBlock = { type: 'text', style: heading ? 'heading' : 'body', text, marks, indented: head.line.from - head.from > body * 0.5, page: head.line.page + 1 }
      const { prev } = now
      add(block, head, prev?.column !== head.column || middle(head.line) - middle(prev.line) > head.pitch * 1.45)
    }
    now = null
  }
  lines.forEach((next, i) => {
    const prev = lines[i - 1]
    if (now && prev && reflow && !begins(prev, next, lines[i + 1], now.lines.length === 1, now.text.text, indents)) {
      now.text = joinLines(now.text, next.line, keeps, used)
      now.lines.push(next)
      return
    }
    close()
    // 空出两行以上是场景分隔
    if (prev && prev.column === next.column && !prev.line.alone && middle(next.line) - middle(prev.line) > next.pitch * 2.7 && Math.max(prev.line.size, next.line.size) < body * 1.15 && blocks.at(-1)?.type !== 'break') add({ type: 'break' }, next)
    now = { text: { text: next.line.text, marks: next.line.marks }, lines: [next], prev }
  })
  close()
  return { blocks, places }
}
