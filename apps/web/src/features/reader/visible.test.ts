import { expect, test } from 'vitest'
import { readingIndex, revealOffset } from './visible.ts'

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

test('360x800 竖屏超长句轻点句末词时，滚动露出该词且不越过书眉，拖高拖矮分界线均保持可见', () => {
  const sheet = { top: 64, bottom: 232 }
  // c001-0014 整句高 196px 超过可视 140px，句末词落在 239-268 被 232 开始的面板盖住
  const d = revealOffset(sheet, { top: 72, bottom: 268 }, { top: 239, bottom: 268 })
  expect(d).toBe(56)
  expect(239 - d).toBeGreaterThanOrEqual(72)
  expect(268 - d).toBeLessThanOrEqual(212)

  // 词已经在可视区内且无浪费空位时不动
  expect(revealOffset(sheet, { top: 16, bottom: 212 }, { top: 183, bottom: 212 })).toBe(0)

  // 分界线往上拖高到 190：继续往下滚，保证词底仍在 170 以下（不压面板）
  const taller = revealOffset({ top: 64, bottom: 190 }, { top: 16, bottom: 212 }, { top: 183, bottom: 212 })
  expect(taller).toBe(42)
  expect(183 - taller).toBeGreaterThanOrEqual(72)
  expect(212 - taller).toBeLessThanOrEqual(170)

  // 分界线往下拖矮到 400，整句放得下时滚回句首
  expect(revealOffset({ top: 64, bottom: 400 }, { top: -26, bottom: 170 }, { top: 141, bottom: 170 })).toBe(-98)

  // 分界线略微拖矮（整句仍超出可视区但下方空出）：拉回部分句首且不把词推下去
  expect(revealOffset({ top: 64, bottom: 260 }, { top: -26, bottom: 170 }, { top: 141, bottom: 170 })).toBe(-70)

  // 锚点词在书眉上方时向下拉出
  expect(revealOffset(sheet, { top: -120, bottom: 200 }, { top: 40, bottom: 68 })).toBe(-32)
})
