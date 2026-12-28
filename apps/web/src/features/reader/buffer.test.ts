import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { lacking, learnHeights, newTall, refitted, rescaled, resting, rolling, runAtY, runsBetween, type Sight, SPARE, slotsOf } from './buffer.ts'
import type { Range, Run } from './runs.ts'

const H = 960
const runs = (count: number, size = 300): Run[] => Array.from({ length: count }, (_, i) => ({ key: `r${i}`, from: i, to: i + 1, first: i, last: i, size }))
/** 每一份 1000 像素高 */
const even = (count: number, height = 1000) => newTall(new Array(count).fill(height)).tops
const sight = (y: number, way: -1 | 0 | 1 = 0, speed = 0): Sight => ({ y, h: H, way, speed })
const count = ({ from, to }: Range) => to - from

describe('每一份多高、在哪里', () => {
  test('没量过的先估，量到以后换掉；同一批变了几份只重算一次，给出去的不会再变', () => {
    const tall = newTall([100, 200, 300])
    const before = tall.tops
    expect(before).toEqual([0, 100, 300, 600])
    expect(
      learnHeights(tall, [
        [0, 124],
        [1, 191],
      ]),
    ).toBe(true)
    expect(tall.tops).toEqual([0, 124, 315, 615])
    expect(before).toEqual([0, 100, 300, 600])
    // 一样的、量不到的（0）、别的章留下来的编号都不算
    const same = tall.tops
    expect(
      learnHeights(tall, [
        [0, 124],
        [2, 0],
        [2, Number.NaN],
        [9, 50],
        [-1, 50],
      ]),
    ).toBe(false)
    expect(tall.tops).toBe(same)
  })
  test('小数留到最后，一份一份加起来也不会差出去', () => {
    const tall = newTall(new Array(76).fill(1000))
    learnHeights(
      tall,
      tall.guess.map((_, i) => [i, 1335.546875] as const),
    )
    expect(tall.tops[76]).toBeCloseTo(76 * 1335.546875, 6)
  })
  test('换了行宽：量过的照比例换算，没量过的照旧估', () => {
    const tall = newTall([100, 200])
    learnHeights(tall, [[0, 120]])
    expect(rescaled(tall, 1.5, [111, 222])).toEqual([180, 222])
  })
  test('任何位置都找得到那一份，边界上算下面的一份', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 900 }), { minLength: 1, maxLength: 60 }), fc.integer({ min: -500, max: 40_000 }), (heights, y) => {
        const { tops } = newTall(heights)
        const n = runAtY(tops, y)
        const wanted = heights.findIndex((_, i) => y < (tops[i + 1] as number))
        expect(n).toBe(wanted < 0 ? heights.length - 1 : wanted)
      }),
    )
    expect(runsBetween(even(10), 1000, 2000)).toEqual({ from: 1, to: 2 })
    expect(runsBetween(even(10), 999, 2001)).toEqual({ from: 0, to: 3 })
    expect(runsBetween(even(10), -400, -10)).toEqual({ from: 0, to: 1 })
  })
})

describe('没有画的地方留空', () => {
  test('画着的加上空的正好是全文的高度，另外留着的几份只算一次', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 900 }), { minLength: 1, maxLength: 40 }), fc.nat(40), fc.nat(12), fc.array(fc.integer({ min: -3, max: 45 }), { maxLength: 6 }), (heights, start, size, extra) => {
        const { tops } = newTall(heights)
        const from = Math.min(start, heights.length)
        const to = Math.min(heights.length, from + size)
        const { slots, tail } = slotsOf(heights.length, { from, to }, extra, tops)
        const drawn = slots.map((s) => s.run)
        expect(drawn).toEqual([...new Set(drawn)].sort((a, b) => a - b))
        for (let n = from; n < to; n++) expect(drawn).toContain(n)
        expect(slots.reduce((sum, s) => sum + s.gap + (heights[s.run] as number), tail)).toBe(tops[heights.length])
        // 每一份的上边都在它该在的地方
        let y = 0
        for (const { run, gap } of slots) {
          y += gap
          expect(y).toBe(tops[run])
          y += heights[run] as number
        }
      }),
    )
  })
  test('远处留着的两份之间也留空；短章没有高度，一处空都没有', () => {
    expect(slotsOf(10, { from: 5, to: 7 }, [1, 2, 9], even(10))).toEqual({
      slots: [
        { run: 1, gap: 1000 },
        { run: 2, gap: 0 },
        { run: 5, gap: 2000 },
        { run: 6, gap: 0 },
        { run: 9, gap: 2000 },
      ],
      tail: 0,
    })
    expect(slotsOf(3, { from: 1, to: 2 }, [], [])).toEqual({ slots: [{ run: 1, gap: 0 }], tail: 0 })
  })
})

describe('正在滚的时候', () => {
  const list = runs(76)
  const tops = even(76)
  test('前面还有一屏以上就什么都不换', () => {
    const cur = { from: 20, to: 24 }
    expect(rolling(cur, list, tops, sight(21_000, 1), false)).toEqual({ range: cur, filling: false })
  })
  test('快到边了一次补一份，补够两屏就停；滚得快补得更远', () => {
    const go = (speed: number) => {
      let state = { range: { from: 20, to: 23 }, filling: false }
      const sizes: number[] = []
      do {
        const before = state.range
        state = rolling(before, list, tops, sight(21_100, 1, speed), state.filling)
        expect(count(state.range) - count(before)).toBeLessThanOrEqual(1)
        sizes.push(state.range.to)
      } while (state.filling)
      return sizes.at(-1)
    }
    expect(go(0.5)).toBe(24)
    expect(go(6)).toBe(26)
  })
  test('一掉头就换到另一边补，刚读过的留着', () => {
    const cur = { from: 20, to: 24 }
    expect(rolling(cur, list, tops, sight(20_300, -1), true)).toEqual({ range: { from: 19, to: 24 }, filling: true })
  })
  test('一直往下滚，画着的份数有上限，眼前的一份也不少', () => {
    let cur: Range = { from: 0, to: 3 }
    let filling = false
    for (let y = 0; y < 60_000; y += 300) {
      const now = rolling(cur, list, tops, sight(y, 1, 8), filling)
      cur = now.range
      filling = now.filling
      expect(lacking(cur, tops, sight(y))).toBe(false)
      // 眼前最多碰到两份
      expect(count(cur)).toBeLessThanOrEqual(SPARE.runs + 2)
    }
  })
  test('一份特别大时按词数收，不等到份数', () => {
    const heavy = runs(76, 1200)
    const { range } = rolling({ from: 18, to: 22 }, heavy, tops, sight(20_100, 1), false)
    expect(count(range)).toBeLessThanOrEqual(4)
    expect(range.from).toBeLessThanOrEqual(20)
    expect(range.to).toBeGreaterThanOrEqual(22)
  })
  test('远跳不挂载沿途内容，首帧多留下一块以补足估高误差，章末不越界', () => {
    expect(rolling({ from: 2, to: 6 }, list, tops, sight(50_200, 1, 40), false).range).toEqual({ from: 50, to: 53 })
    expect(rolling({ from: 60, to: 64 }, list, tops, sight(3100, -1, 40), true).range).toEqual({ from: 3, to: 6 })
    expect(rolling({ from: 2, to: 6 }, list, tops, sight(74_900, 1, 40), false).range).toEqual({ from: 74, to: 76 })
  })
  test('章首、章尾到了头就不再补', () => {
    expect(rolling({ from: 0, to: 4 }, list, tops, sight(100, -1), true)).toEqual({ range: { from: 0, to: 4 }, filling: false })
    expect(rolling({ from: 72, to: 76 }, list, tops, sight(74_900, 1, 9), true)).toEqual({ range: { from: 72, to: 76 }, filling: false })
  })
})

describe('停稳以后', () => {
  test('无论停在哪里、画着多少，一次一份，最后都收到前后各一屏上下，再问也不动', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 300, max: 2600 }), { minLength: 13, maxLength: 60 }), fc.nat(60), fc.nat(12), fc.double({ min: 0, max: 1, noNaN: true }), (heights, start, size, part) => {
        const { tops } = newTall(heights)
        const total = heights.length
        const y = part * Math.max(0, (tops[total] as number) - H)
        let cur: Range = { from: Math.min(start, total - 1), to: Math.min(total, Math.min(start, total - 1) + 1 + size) }
        for (let i = 0; ; i++) {
          expect(i).toBeLessThan(100)
          const next = resting(cur, tops, sight(y))
          if (next.from === cur.from && next.to === cur.to) break
          cur = next
        }
        expect(lacking(cur, tops, sight(y))).toBe(false)
        expect(count(cur)).toBeLessThanOrEqual(14)
        const most = runsBetween(tops, y - 1.5 * H, y + 2.5 * H)
        expect(cur.from).toBeGreaterThanOrEqual(most.from)
        expect(cur.to).toBeLessThanOrEqual(most.to)
      }),
    )
  })
})

describe('换了行宽', () => {
  test('点的词在屏幕的哪个高度，换行以后眼前都不缺', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 300, max: 2600 }), { minLength: 13, maxLength: 40 }), fc.double({ min: 0.5, max: 2, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (heights, scale, part, hold) => {
        const old = newTall(heights).tops
        const next = newTall(heights.map((h) => h * scale)).tops
        const y = part * Math.max(0, (old.at(-1) as number) - H)
        const range = refitted(old, next, y, H)
        const mine = (y + hold * H) * scale - hold * H
        expect(lacking(range, next, sight(mine))).toBe(false)
      }),
    )
  })
})
