import { expect, test } from 'vitest'
import { shelfResults } from './store.ts'

test.each([0, 8, 9, 99, 100, 101, 199, 200, 201, 215, 217, 401])('书架 %d 条从摘要展开，翻到末尾不遗漏', (length) => {
  const hits = Array.from({ length }, (_, i) => i)
  let result = shelfResults(hits, 8)
  expect(result.rows).toEqual(hits.slice(0, 8))
  for (const limit of [200, 400, 600]) {
    if (result.next === null) break
    expect(result.next).toBe(limit)
    result = shelfResults(hits, result.next)
    expect(result.rows).toEqual(hits.slice(0, limit))
  }
  expect(result.next).toBeNull()
  expect(result.rows).toEqual(hits)
})
