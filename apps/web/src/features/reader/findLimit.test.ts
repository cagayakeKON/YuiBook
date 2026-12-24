import { expect, test } from 'vitest'
import { findPage } from './findLimit.ts'

test.each([99, 100, 101, 199, 200, 201, 215])('书内查找 %d 条，分批追加至末条无重复', (length) => {
  const all = Array.from({ length }, (_, i) => i)
  let page = findPage(all, 1)
  expect(page.rows).toHaveLength(Math.min(100, length))
  expect(page.more).toBe(length > 100)
  for (let n = 2; n <= 3; n++) {
    page = findPage(all, n)
    expect(page.rows).toHaveLength(Math.min(100 * n, length))
    expect(page.more).toBe(length > 100 * n)
  }
  expect(page.rows).toEqual(all)
})
