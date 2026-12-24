import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { shelfColumns } from './columns.ts'

const wide = (width: number, count: number) => {
  const { columns, gap } = shelfColumns(width, count, width < 580)
  return { columns, cover: (width + gap) / columns - gap }
}

describe('封面一排放几本', () => {
  test('iPad 横屏：六本刚好排满一排，再多一本也不会突然变大', () => {
    expect([4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => wide(1044, n).columns)).toEqual([4, 5, 6, 5, 5, 5, 5, 5, 6])
  })
  test('手机上一排两本', () => {
    for (const n of [1, 2, 3, 6, 7, 20]) expect(wide(358, n).columns).toBe(2)
  })
  test('书多了以后，一排几本只看宽度', () => {
    fc.assert(
      fc.property(fc.integer({ min: 320, max: 2400 }), fc.integer({ min: 40, max: 300 }), fc.integer({ min: 40, max: 300 }), (width, a, b) => {
        expect(wide(width, a).columns).toBe(wide(width, b).columns)
      }),
    )
  })
  test('排不满一排时撑满，不在右边留一块空', () => {
    expect(wide(2200, 6).columns).toBe(6)
  })
  test('超过一排以后，封面不会太小也不会太大', () => {
    fc.assert(
      fc.property(fc.integer({ min: 320, max: 2400 }), fc.integer({ min: 24, max: 300 }), (width, n) => {
        const { cover } = wide(width, n)
        expect(cover).toBeGreaterThan(125)
        expect(cover).toBeLessThan(271)
      }),
    )
  })
})
