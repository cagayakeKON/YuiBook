import type { ChapterBlock } from '../../data/index.ts'
import { type Range, type Run, rangeOn, type Start } from './runs.ts'

/**
 * 长章没有存着的排版、又要从中间打开时，先从那一句所在的一份排起，不等前面的都排完。
 *
 * 这里的栏从那一份的开头数起：它从第 0 栏的顶上开始，前面的几份是负数。
 * 这些数字只用来把眼前几页摆好，和整章从头排出来的页码不是一回事，所以不给人看，也不存下来。
 * 整章在后面另外排（useRuns 的 spots），两边眼前的字正好对得上时才换过去。
 */
export interface Local {
  /** 从第几份排起 */
  readonly origin: number
  /** 每一份从哪里开始、停在哪里。starts[hi] 也知道：就是 ends[hi - 1] */
  starts: (Start | undefined)[]
  ends: (Start | undefined)[]
  /** 排好了的是第几份到第几份（不含） */
  lo: number
  hi: number
}

export const newLocal = (origin: number): Local => {
  const starts: (Start | undefined)[] = []
  starts[origin] = { column: 0, top: 0 }
  return { origin, starts, ends: [], lo: origin, hi: origin }
}

/** 第几栏到第几栏（含）上有哪几份。只算位置已经知道的 */
export const localRange = (local: Local, first: number, last: number): Range => rangeOn(local.starts, first, last, local.lo)

/** 记下第 n 份停在哪里，后面一份就从那里开始。停的地方变了，再后面的都要重新排 */
export function setEnd(local: Local, n: number, end: Start): void {
  const next = local.starts[n + 1]
  local.ends[n] = end
  if (n + 1 > local.hi) local.hi = n + 1
  if (next && next.column === end.column && Math.abs(next.top - end.top) <= 0.5) return
  local.starts.length = Math.min(local.starts.length, n + 1)
  local.ends.length = Math.min(local.ends.length, n + 1)
  local.starts[n + 1] = end
  local.hi = n + 1
}

/** 字变了（字体、注音）：从第 n 份起往外的都不算数，要重新排。at 是眼前的第一份，它不动 */
export function forget(local: Local, n: number, at: number): void {
  if (n >= at) {
    local.starts.length = Math.min(local.starts.length, n + 1)
    local.ends.length = Math.min(local.ends.length, n)
    local.hi = Math.min(local.hi, n)
    return
  }
  for (let i = local.lo; i <= n; i++) {
    local.starts[i] = undefined
    local.ends[i] = undefined
  }
  local.lo = Math.max(local.lo, n + 1)
}

/** 差这么多还算停在同一行 */
const SAME = 1.5
/**
 * 往前补一份：从哪里开始排，才会正好停在下一份开始的地方。
 *
 * 眼前的字不能动，所以只能倒着找。每一份的字数不变，开头往下挪几行，结尾也差不多跟着挪几行，先量一次，差几行补几行。
 * 图不能拆开、一段的最后两行要连着，所以不一定正好对得上：对不上就留一点空，绝不盖住后面的字。
 * measure 是从第 0 栏、这个高度开始排时停在哪里。
 */
export function fitBefore(next: Start, line: number, height: number, measure: (top: number) => Start | undefined): { start: Start; end: Start } | null {
  const rows = Math.max(1, Math.floor((height + 0.5) / line))
  // 下一份从一栏的顶上开始，这一份就停在前一栏的最下面
  const atTop = next.top < line / 2
  const goal = atTop ? { column: next.column - 1, top: height } : next
  /** 剩下的空不到一行，就是连着的 */
  const enough = atTop ? line - 0.5 : line / 2
  let best: { start: Start; end: Start; gap: number } | null = null
  const tried = new Set<number>()
  let row = 0
  while (tried.size < 6 && !tried.has(row)) {
    tried.add(row)
    const end = measure(row * line)
    if (!end) return null
    // 停得比要的低，就整份往前挪一栏
    const over = end.top > goal.top + SAME
    const column = goal.column - (over ? 1 : 0)
    const gap = goal.top - end.top + (over ? height : 0)
    if (!best || gap < best.gap - 0.5) best = { start: { column: column - end.column, top: row * line }, end: { column, top: end.top }, gap }
    if (gap < enough) break
    row = (row + Math.max(1, Math.floor((gap + SAME) / line))) % rows
  }
  return best && { start: best.start, end: best.end }
}

/** 从第 n 栏开始的一页。栏可以是负数 */
export const pageOfColumn = (column: number, columns: number): number => Math.floor(column / columns)

/**
 * 眼前这一页上的字，两种排法是不是一样：每一份都从同样的高度开始，左右差的栏数也都一样，又正好差整页。
 * 是的话返回差几页，不是就返回 null。
 * full 是一栏里剩下不到一行时的高度：从那里开始的，字都在下一栏的顶上，和从顶上开始是一回事。
 */
export function agreement(local: Local, exact: readonly (Start | undefined)[], page: number, columns: number, full: number): number | null {
  const plain = ({ column, top }: Start): Start => (top > full ? { column: column + 1, top: 0 } : { column, top })
  const { from, to } = localRange(local, page * columns, page * columns + columns - 1)
  let shift: number | null = null
  for (let i = from; i < to; i++) {
    const [a, b] = [local.starts[i], exact[i]]
    if (!a || !b) return null
    const [mine, real] = [plain(a), plain(b)]
    const by = real.column - mine.column
    if (Math.abs(mine.top - real.top) > 0.5 || by % columns !== 0 || (shift !== null && by !== shift)) return null
    shift = by
  }
  return shift === null ? null : shift / columns
}

/** 一栏有多宽、多高，用来估算一段字占几行 */
export interface Measure {
  /** 一行放得下几个全角字 */
  em: number
  /** 一栏有几行 */
  rows: number
}
const widthOf = (text: string): number => {
  let n = 0
  for (let i = 0; i < text.length; i++) n += text.charCodeAt(i) > 0x2e7f ? 1 : 0.5
  return n
}
/** 估算第几份占几行，和其中某一句前面有几行。只用来决定先画几份，画多画少都会再从页面上量 */
export type Rows = (run: number, until?: number) => number
export const roughRows =
  (runs: readonly Run[], blocks: readonly ChapterBlock[], { em, rows }: Measure): Rows =>
  (n, until) => {
    const run = runs[n]
    let sum = 0
    for (const b of run ? blocks.slice(run.from, run.to) : []) {
      if (b.type === 'image') {
        sum += b.size === 'page' ? rows : Math.min(rows, 8)
        continue
      }
      if (b.type !== 'text') {
        sum += 2
        continue
      }
      let width = 0
      for (const s of b.sentences) {
        if (s.index === until) return sum + Math.floor(width / em)
        width += widthOf(s.text)
      }
      sum += Math.max(1, Math.ceil(width / em))
    }
    return sum
  }

/** 从第 here 份排起，要画到第几份（不含），那一句所在的那一页才画得全 */
export function showing(rowsOf: Rows, here: number, sentence: number, total: number, page: number): number {
  const need = (Math.floor(rowsOf(here, sentence) / page) + 1) * page
  let to = here
  for (let have = 0; to < total && have < need; to++) have += rowsOf(to)
  return Math.max(here + 1, to)
}
