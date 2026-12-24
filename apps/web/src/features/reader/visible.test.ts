import { expect, test } from 'vitest'
import { readingIndex } from './visible.ts'

const area = { top: 64, bottom: 670 }
const boxes = [
  { top: -300, bottom: 54 },
  { top: 60, bottom: 85 },
  { top: 86, bottom: 115 },
  { top: 660, bottom: 695 },
]
const first = (open: number, plate = false) => readingIndex(area, boxes, open, plate)

test('阅读以第一个完整句为准，解释可见时优先，滚出书眉或播放器后不再优先', () => {
  expect(first(0)).toBe(2)
  expect(first(1)).toBe(1)
  expect(first(3)).toBe(3)
  expect(first(-1)).toBe(2)
  expect(readingIndex(area, [...boxes, { top: 675, bottom: 748 }], 4, false)).toBe(2)
})
test('扉页上选中正文就按正文算，超长句按可见部分算', () => {
  expect(first(-1, true)).toBe(-1)
  expect(first(2, true)).toBe(2)
  expect(readingIndex(area, [{ top: -100, bottom: 1000 }], -1, false)).toBe(0)
  expect(readingIndex(area, [], -1, false)).toBe(-1)
})
