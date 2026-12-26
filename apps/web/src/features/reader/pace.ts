/**
 * 后台排版的节奏。整章要量几十份，每一份都占着主线程，所以：
 * - 一次只占 BUDGET 这么久，量得快的机器一次多量几份，慢的一次一份；
 * - 人在点、在翻、在按键时让开；
 * - 一直有人在动也不能永远不做，等够了就做一份。
 */
const BUDGET = 12
/** 碰过屏幕、按过键以后，这么久没有再动才接着做 */
const QUIET = 120
/** 等了这么久还轮不到，就先做一份。眼前前后几页马上要用，等得短一些 */
export const PATIENCE = { neighbor: 400, chapter: 1500 } as const

export interface Waiting {
  now: number
  /** 从什么时候开始等的 */
  since: number
  /** 手指还按着、拖着这一页。放开以前一直等 */
  held: boolean
  /** 翻页的动画到什么时候放完 */
  busyUntil: number
  /** 上一次碰屏幕、按键是什么时候 */
  touched: number
}
/** 还要等多久。0 是现在就做 */
export function restFor({ now, since, held, busyUntil, touched }: Waiting, patience: number): number {
  if (held) return QUIET
  const until = Math.max(busyUntil, touched + QUIET)
  return Math.max(0, Math.min(until, since + patience) - now)
}
/** 等不及了才做的，只做一份 */
export const starved = ({ now, busyUntil, touched }: Waiting): boolean => now < Math.max(busyUntil, touched + QUIET)

/** 下一次量几份。each 是最近一份用了多久，还没有量过是 0 */
export const batchFor = (each: number, most: number): number => (each > 0 ? Math.min(most, Math.max(1, Math.floor(BUDGET / each))) : 1)
/** 记下这一次用了多久。慢了马上跟上，快了慢慢加 */
export const learned = (each: number, count: number, took: number): number => {
  const now = took / Math.max(1, count)
  return !each || now > each ? now : each * 0.7 + now * 0.3
}

let touched = Number.NEGATIVE_INFINITY
let watching = 0
const touch = () => {
  touched = performance.now()
}
const INPUTS = ['pointerdown', 'pointerup', 'keydown', 'wheel', 'touchmove'] as const
export const lastTouch = (): number => touched
/** 开始看有没有人在动。返回的函数停下 */
export function watchTouch(): () => void {
  if (watching++ === 0) for (const name of INPUTS) window.addEventListener(name, touch, { capture: true, passive: true })
  return () => {
    if (--watching === 0) for (const name of INPUTS) window.removeEventListener(name, touch, { capture: true })
  }
}
