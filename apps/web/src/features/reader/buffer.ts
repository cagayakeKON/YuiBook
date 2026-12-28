import type { Range, Run } from './runs.ts'

/**
 * 往下滚的长章：每一份多高、离开头多远、现在该画着哪几份。这里只算数，不碰页面。
 * 第几份的高度换算成位置以后，滚动时不用再去问每一份画在哪里。
 */
export interface Tall {
  /** 量过的高度。没有量过的是 undefined */
  readonly real: (number | undefined)[]
  /** 没有量过时先当作这么高 */
  readonly guess: readonly number[]
  /** 每一份的上边离第一份的上边多远，最后多一格是总高。高度变了就换一份新的，给出去的不会再变 */
  tops: readonly number[]
}
const topsOf = (real: readonly (number | undefined)[], guess: readonly number[]): number[] => {
  const tops = [0]
  for (let i = 0; i < guess.length; i++) tops.push((tops[i] as number) + (real[i] ?? (guess[i] as number)))
  return tops
}
export const newTall = (guess: readonly number[]): Tall => ({ real: new Array(guess.length).fill(undefined), guess, tops: topsOf([], guess) })
/** 记下一批量到的高度，累计的位置只重算一次。有没有变 */
export function learnHeights(tall: Tall, seen: Iterable<readonly [run: number, height: number]>): boolean {
  let changed = false
  for (const [n, height] of seen) {
    if (!(height > 0) || n < 0 || n >= tall.guess.length || tall.real[n] === height) continue
    tall.real[n] = height
    changed = true
  }
  if (changed) tall.tops = topsOf(tall.real, tall.guess)
  return changed
}
/** 换了行宽、字号：量过的按比例换算，比从头估准。一份都没有量过的照旧估 */
export const rescaled = (old: Tall, scale: number, rough: readonly number[]): number[] => rough.map((h, i) => (old.real[i] === undefined ? h : old.real[i] * scale))

/** 离第一份的上边 y 的地方是第几份。比开头还靠上算第一份，过了末尾算最后一份 */
export function runAtY(tops: readonly number[], y: number): number {
  let [low, high] = [0, Math.max(0, tops.length - 2)]
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if ((tops[mid] as number) <= y) low = mid
    else high = mid - 1
  }
  return low
}
/** 从 top 到 bottom 碰得到哪几份 */
export function runsBetween(tops: readonly number[], top: number, bottom: number): Range {
  const from = runAtY(tops, top)
  const last = runAtY(tops, bottom)
  return { from, to: (last > from && tops[last] === bottom ? last - 1 : last) + 1 }
}

/** 画着的一份，和它前面没有画的那一段有多高 */
export interface Slot {
  run: number
  gap: number
}
/** 画着的几份照书里的顺序排好。没有画的每一段只留一个空，另外留着的几份不再算进空里 */
export function slotsOf(total: number, { from, to }: Range, extra: readonly number[], tops: readonly number[]): { slots: Slot[]; tail: number } {
  const drawn = new Set(extra.filter((n) => n >= 0 && n < total))
  for (let n = Math.max(0, from); n < Math.min(total, to); n++) drawn.add(n)
  const room = (a: number, b: number) => (a < b ? (tops[b] ?? 0) - (tops[a] ?? 0) : 0)
  let next = 0
  const slots = [...drawn]
    .sort((a, b) => a - b)
    .map((run) => {
      const gap = room(next, run)
      next = run + 1
      return { run, gap }
    })
  return { slots, tail: room(next, total) }
}

/** 眼前是哪一段：离第一份的上边多远、一屏多高、往哪边滚、每秒滚几屏 */
export interface Sight {
  y: number
  h: number
  way: -1 | 0 | 1
  speed: number
}
/** 前面只剩一屏就开始补，补到两屏。滚得快就早一点、多一点，最多补到四屏 */
const REFILL = 1
const FULL = 2
/** 每秒滚这么多屏以内算慢慢读，再快就一点一点往上加 */
const CALM = 1.5
const RUSH = 4
/** 停稳以后前后各留一屏。多出半屏以内的先不收，免得在边上来回拆 */
const REST = 1
const SLACK = 0.5
/** 眼前以外最多留这么多：几份、多少个词。一份约 300 个词，画出来约 700 个节点 */
export const SPARE = { runs: 8, words: 2700 } as const
/** 停稳以后一共不超过几份 */
const RESTED = 12

const spare = (runs: readonly Run[], range: Range, seen: Range) => {
  let words = 0
  let count = 0
  for (let n = range.from; n < range.to; n++) {
    if (n >= seen.from && n < seen.to) continue
    count++
    words += runs[n]?.size ?? 0
  }
  return count > SPARE.runs || words > SPARE.words
}
/** 眼前有没有还没画出来的 */
export const lacking = (cur: Range, tops: readonly number[], { y, h }: Sight): boolean => {
  const seen = runsBetween(tops, y, y + h)
  return seen.from < cur.from || seen.to > cur.to
}
/**
 * 正在滚：该画着哪几份。眼前缺了就马上补齐；前面快不够了一次多一份，filling 是正在补、还没有补够。
 * 身后的先留着，超过 SPARE 才从最远的一头收。收也收不出来就先不往前补。
 */
export function rolling(cur: Range, runs: readonly Run[], tops: readonly number[], sight: Sight, filling: boolean): { range: Range; filling: boolean } {
  const { y, h, way, speed } = sight
  const seen = runsBetween(tops, y, y + h)
  // 远跳时按估高定位。新块实排可能更矮，首帧多画紧邻的下一块，避免等停稳后才补屏底。
  if (seen.to < cur.from || seen.from > cur.to) {
    const next = { from: seen.from, to: Math.min(runs.length, seen.to + 1) }
    return { range: spare(runs, next, seen) ? seen : next, filling: true }
  }
  const full = { from: Math.min(cur.from, seen.from), to: Math.max(cur.to, seen.to) }
  const lacked = full.from !== cur.from || full.to !== cur.to
  let next = full
  if (!lacked && way) {
    const rush = Math.max(0, Math.min(1, (speed - CALM) / (RUSH - CALM)))
    const left = (way > 0 ? (tops[cur.to] ?? 0) - (y + h) : y - (tops[cur.from] ?? 0)) / h
    const ended = way > 0 ? cur.to >= runs.length : cur.from <= 0
    if (ended || left >= (filling ? FULL + rush * 2 : REFILL + rush)) return { range: cur, filling: false }
    next = way > 0 ? { from: cur.from, to: cur.to + 1 } : { from: cur.from - 1, to: cur.to }
  }
  while (spare(runs, next, seen)) {
    // 只收身后的；没有方向时收离得远的一头
    const tail = way ? way < 0 : next.to - seen.to > seen.from - next.from
    if (tail ? next.to <= seen.to : next.from >= seen.from) return { range: lacked ? next : cur, filling: false }
    next = tail ? { from: next.from, to: next.to - 1 } : { from: next.from + 1, to: next.to }
  }
  return { range: next, filling: true }
}
/** 停稳了：前后各补到一屏，再把远处的收走。一次一份，都好了就原样还回来 */
export function resting(cur: Range, tops: readonly number[], { y, h }: Sight): Range {
  const want = runsBetween(tops, y - h * REST, y + h * (1 + REST))
  if (want.to <= cur.from || want.from >= cur.to) return want
  const room = cur.to - cur.from < RESTED
  if (room && cur.to < want.to) return { from: cur.from, to: cur.to + 1 }
  if (room && cur.from > want.from) return { from: cur.from - 1, to: cur.to }
  const keep = runsBetween(tops, y - h * (REST + SLACK), y + h * (1 + REST + SLACK))
  const [above, below] = [keep.from - cur.from, cur.to - keep.to]
  if (above <= 0 && below <= 0) return cur
  return above >= below ? { from: cur.from + 1, to: cur.to } : { from: cur.from, to: cur.to - 1 }
}
/**
 * 换了行宽、字号，每一份都变了高度：先画哪几份，眼前才不缺。
 * 人盯着的那个词可能在屏幕的任何高度，所以按它在最上面和最下面各算一次。
 */
export function refitted(old: readonly number[], next: readonly number[], y: number, h: number): Range {
  const at = (hold: number) => {
    const n = runAtY(old, y + hold)
    const [top, bottom] = [old[n] ?? 0, old[n + 1] ?? 0]
    const part = bottom > top ? (y + hold - top) / (bottom - top) : 0
    const mine = (next[n] ?? 0) + part * ((next[n + 1] ?? 0) - (next[n] ?? 0)) - hold
    return runsBetween(next, mine, mine + h)
  }
  const [a, b] = [at(0), at(h)]
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) }
}
