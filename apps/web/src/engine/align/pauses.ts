import type { HeardWord, Placed } from './locate.ts'

/** 从第几秒到第几秒没有人说话 */
export type Pause = [from: number, to: number]

const STEP = 0.01
/** 比这短的停顿，是说话中间换气 */
const SHORTEST = 0.25

/** 找出停顿。多大声算说话，由这一段自己最轻和最响的地方决定，不同的录音不用调 */
export function pausesOf(samples: Float32Array, rate: number, at = 0): Pause[] {
  const size = Math.max(1, Math.round(rate * STEP))
  const loud = new Float32Array(Math.floor(samples.length / size))
  for (let i = 0; i < loud.length; i++) {
    let sum = 0
    for (let k = i * size; k < (i + 1) * size; k++) sum += (samples[k] as number) ** 2
    loud[i] = 20 * Math.log10(Math.sqrt(sum / size) * 32768 + 1)
  }
  if (!loud.length) return []
  const sorted = loud.toSorted()
  const [quiet, voice] = [0.05, 0.8].map((p) => sorted[Math.floor(p * (sorted.length - 1))] as number) as [number, number]
  // 从头到尾一样响：全是声音，或者全是安静，都分不出停顿
  if (voice - quiet < 6) return []
  const line = quiet + (voice - quiet) * 0.35
  const out: Pause[] = []
  const second = (i: number) => Math.round((at + (i * size) / rate) * 1000) / 1000
  for (let i = 0; i < loud.length; ) {
    if ((loud[i] as number) > line) {
      i++
      continue
    }
    let to = i
    while (to < loud.length && (loud[to] as number) <= line) to++
    if ((to - i) * STEP >= SHORTEST) out.push([second(i), second(to)])
    i = to
  }
  return out
}

/** 从停顿结束的地方再提前一点点，第一个音才不会被切掉 */
const LEAD = 0.05
/** 识别常把一句的开头提前到停顿里。在附近找最长的停顿，从停顿结束的地方开始 */
function begin(p: { from: number; to: number; words: [number, number] }, words: readonly HeardWord[], pauses: readonly Pause[]): number {
  const from = p.from - 0.5
  const first = words[p.words[0]]?.to ?? p.from
  let to = Math.max(first, p.from + 0.15)
  if (p.to - p.from > 1) to = Math.min(to, p.to - 0.3)
  let [lo, hi] = [0, pauses.length]
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((pauses[mid] as Pause)[1] < from) lo = mid + 1
    else hi = mid
  }
  let best: Pause | null = null
  for (let i = lo; i < pauses.length && (pauses[i] as Pause)[0] < to; i++) {
    const x = pauses[i] as Pause
    if (x[1] <= to + 6 && (!best || x[1] - x[0] > best[1] - best[0])) best = x
  }
  return best ? Math.max(best[0], best[1] - LEAD) : p.from
}

/** 多出来的声音超过这么多秒，才算读了原文里没有的字 */
const ASIDE = 3
export interface Times {
  start: number | null
  /** 后面接着一段原文里没有的声音，这一句到哪里结束 */
  end: number | null
}
/** 每句从第几秒开始。没有认定的句子没有时间，不猜 */
export function timesOf(placed: readonly Placed[], accepted: (n: number) => boolean, words: readonly HeardWord[], pauses: readonly Pause[], seconds: readonly number[]): Times[] {
  const out = placed.map((): Times => ({ start: null, end: null }))
  let last = -1
  let before: { n: number; p: Extract<Placed, { words: unknown }> } | null = null
  const close = (next: number, until: number) => {
    if (!before) return
    let extra = 0
    for (let w = before.p.words[1]; w < until; w++) extra += (words[w] as HeardWord).to - (words[w] as HeardWord).from
    for (let k = before.n + 1; k < next; k++) extra -= seconds[k] ?? 0
    if (extra > ASIDE) (out[before.n] as Times).end = before.p.to
  }
  placed.forEach((p, n) => {
    if (p.state === 'none' || !accepted(n)) return
    close(n, p.words[0])
    let start = begin(p, words, pauses)
    if (start <= last) start = Math.max(p.from, last + 0.01)
    ;(out[n] as Times).start = start
    last = start
    before = { n, p }
  })
  close(placed.length, words.length)
  return out
}
