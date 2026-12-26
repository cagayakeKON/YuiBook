import { describe, expect, it } from 'vitest'
import { batchFor, learned, PATIENCE, restFor, starved, type Waiting } from './pace.ts'

const calm: Waiting = { now: 10_000, since: 10_000, held: false, busyUntil: 0, touched: 0 }

describe('后台排版的节奏', () => {
  it('没有人在动就马上做', () => {
    expect(restFor(calm, PATIENCE.chapter)).toBe(0)
    expect(starved(calm)).toBe(false)
  })
  it('刚点过、翻页的动画还在放，就等到停下来', () => {
    expect(restFor({ ...calm, touched: 9_950 }, PATIENCE.chapter)).toBe(70)
    expect(restFor({ ...calm, busyUntil: 10_300, touched: 9_950 }, PATIENCE.chapter)).toBe(300)
  })
  it('一直有人在动，等够了也做一份，不会永远轮不到', () => {
    // 每隔 50 毫秒按一次键
    let now = 10_000
    const since = now
    for (;;) {
      const rest = restFor({ ...calm, now, since, touched: now }, PATIENCE.chapter)
      if (!rest) break
      now += Math.min(rest, 50)
    }
    expect(now - since).toBe(PATIENCE.chapter)
    expect(starved({ ...calm, now, since, touched: now })).toBe(true)
  })
  it('前后几页比整章先轮到', () => {
    const busy = { ...calm, since: 9_500, touched: 10_000 }
    expect(restFor(busy, PATIENCE.neighbor)).toBe(0)
    expect(restFor(busy, PATIENCE.chapter)).toBeGreaterThan(0)
  })
  it('手指还拖着这一页，等多久都不做', () => {
    expect(restFor({ ...calm, since: 0, held: true }, PATIENCE.neighbor)).toBeGreaterThan(0)
  })
})
describe('一次量几份', () => {
  it('第一次只量一份，再看用了多久', () => {
    expect(batchFor(0, 4)).toBe(1)
    expect(batchFor(2, 4)).toBe(4)
    expect(batchFor(5, 4)).toBe(2)
    expect(batchFor(40, 4)).toBe(1)
  })
  it('慢了马上少量，快了慢慢加', () => {
    expect(learned(0, 2, 10)).toBe(5)
    expect(learned(5, 1, 20)).toBe(20)
    expect(learned(20, 1, 10)).toBeCloseTo(17)
  })
})
