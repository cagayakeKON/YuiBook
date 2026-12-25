import { expect, test } from 'vitest'
import { paneWidth, shownColumns } from './columns.ts'

test('详情的宽度：四成，最窄 321，最宽 440', () => {
  expect([600, 900, 1400].map(paneWidth)).toEqual([321, 360, 440])
})
test.each([
  // 选了几栏、窗口里一共多宽、旁边有没有详情、排几栏
  ['电脑上放得下就照选的排', 3, 1148, false, 3],
  ['旁边开着详情，三栏先排成三栏放得下的那么多', 3, 1148, true, 3],
  ['iPad 横屏，三栏开着详情先排两栏', 3, 1059, true, 2],
  ['iPad 横屏，两栏开着详情还是两栏', 2, 1059, true, 2],
  ['iPad 竖屏，两栏开着详情先排一栏', 2, 699, true, 1],
  ['iPad 竖屏，关掉以后回到两栏', 2, 699, false, 2],
  ['窗口拉窄，先排一栏', 3, 500, false, 1],
  ['放得下再多，也不超过选的', 1, 2200, false, 1],
  ['还没有量到多宽，先照选的', 3, 0, false, 3],
] as const)('%s', (_, chosen, room, beside, columns) => {
  expect(shownColumns(chosen, 'wide', room, beside)).toBe(columns)
})
test('手机上选了两栏，360 宽也是两栏', () => {
  expect(shownColumns(2, 'phone', 340, false)).toBe(2)
  expect(shownColumns(1, 'phone', 340, false)).toBe(1)
})
