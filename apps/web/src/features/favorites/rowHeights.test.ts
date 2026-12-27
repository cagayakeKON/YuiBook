import { expect, test } from 'vitest'
import { RowHeights } from './rowHeights.ts'

test('空列表、起止边界及不完整的最后一行', () => {
  const empty = new RowHeights([])
  expect(empty.at(0)).toBe(-1)
  expect(empty.range(0, 568)).toEqual({ first: 0, end: 0 })
  const rows = new RowHeights([13, 25.5, 65])
  expect([-1, 0, 12.5, 13, 38, 38.5, 104].map((y) => rows.at(y))).toEqual([0, 0, 0, 1, 1, 2, 2])
  expect(rows.measure(-1, 9)).toBe(0)
  expect(rows.measure(0, 0)).toBe(0)
  expect(rows.measure(1, 25.51)).toBe(0)
  expect(rows.top(3)).toBe(103.5)
})

test('一万行先估高，再交错回填真实高度，逐行核对累计高度与反向定位', () => {
  const expected = Array<number>(10000).fill(94)
  const rows = new RowHeights(expected)
  for (let n = 0; n < 10000; n++) {
    const i = (n * 31) % 10000
    const h = 48 + (n % 259) * 0.75
    expect(rows.measure(i, h)).toBe(h - 94)
    expected[i] = h
  }
  let y = 0
  for (const [i, h] of expected.entries()) {
    expect(rows.top(i)).toBe(y)
    expect(rows.at(y)).toBe(i)
    expect(rows.at(y + h - 0.125)).toBe(i)
    y += h
  }
  expect(rows.top(10000)).toBe(y)
  const range = rows.range(y / 2, 720)
  expect(rows.top(range.first)).toBeLessThanOrEqual(y / 2 - 720)
  expect(rows.top(range.end)).toBeGreaterThan(y / 2 + 1440)
  expect(range.end - range.first).toBeLessThan(50)
  expect(rows.range(y - 720, 720).end).toBe(10000)
})
