import { expect, test } from 'vitest'
import { summarizePick } from './useList.ts'

const items = (...ids: string[]) => ids.map((id) => ({ id }))

test('没有选中或都在眼前时，不阻止操作', () => {
  expect(summarizePick(items('a', 'b'), [])).toEqual({ count: 0, visible: 0, hidden: 0, every: false, hiddenOnly: false })
  expect(summarizePick(items('a', 'b'), items('a'))).toEqual({ count: 1, visible: 1, hidden: 0, every: false, hiddenOnly: false })
  expect(summarizePick(items('a', 'b'), items('a', 'b'))).toEqual({ count: 2, visible: 2, hidden: 0, every: true, hiddenOnly: false })
})

test('搜索无结果或当前列表不含任何已选项时，标为 hiddenOnly 以防误删隐藏项', () => {
  expect(summarizePick([], items('a'))).toEqual({ count: 1, visible: 0, hidden: 1, every: false, hiddenOnly: true })
  expect(summarizePick(items('b', 'c'), items('a'))).toEqual({ count: 1, visible: 0, hidden: 1, every: false, hiddenOnly: true })
})

test('跨筛选同时选中可见项和隐藏项时，准确统计两者并保留可见全选判断', () => {
  expect(summarizePick(items('b', 'c'), items('a', 'b'))).toEqual({ count: 2, visible: 1, hidden: 1, every: false, hiddenOnly: false })
  expect(summarizePick(items('b', 'c'), items('a', 'b', 'c'))).toEqual({ count: 3, visible: 2, hidden: 1, every: true, hiddenOnly: false })
})
