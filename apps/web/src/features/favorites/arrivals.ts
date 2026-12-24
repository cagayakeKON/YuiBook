import type { Write } from '../../data/db/index.ts'

/** 刚刚存的才说。应用没开着时存的，不补 */
const FRESH = 2 * 60_000
/** 一个一个存的，这么久以内合在一起数 */
const TOGETHER = 20_000

export interface Arrival {
  by: string
  at: number
  count: number
  /** 全是单词 */
  words: boolean
}
/** 传来的里面，外面的 AI 刚存的有几条。前面刚说过同一个的，接着数。没有就是 null */
export function arrival(writes: readonly Write[], last: Arrival | null, now: number): Arrival | null {
  // 两个时间一样的是刚存的，后来改过的不一样
  const fresh = writes.flatMap((w) => (w.collection === 'favorites' && w.record?.by && w.record.createdAt === w.record.updatedAt && Math.abs(now - w.record.createdAt) < FRESH ? [w.record] : []))
  const by = fresh[0]?.by
  if (!by) return null
  const mine = fresh.filter((f) => f.by === by)
  const before = last?.by === by && now - last.at < TOGETHER ? last : { count: 0, words: true }
  return { by, at: now, count: before.count + mine.length, words: before.words && mine.every((f) => f.kind === 'word') }
}
