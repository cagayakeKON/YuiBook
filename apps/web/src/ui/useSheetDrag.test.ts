import { expect, test } from 'vitest'
import { sheetLetGo } from './useSheetDrag.ts'

test('拉得够远就关，慢一点也关', () => {
  expect(sheetLetGo(73, 5000)).toBe(true)
  expect(sheetLetGo(72, 5000)).toBe(false)
})
test('拉得不远，但是甩得快也关', () => {
  expect(sheetLetGo(40, 60)).toBe(true)
  expect(sheetLetGo(40, 400)).toBe(false)
})
test('只碰了一下，再快也不关', () => {
  expect(sheetLetGo(20, 1)).toBe(false)
  expect(sheetLetGo(0, 0)).toBe(false)
})
