import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepLastPage, type LastPage, lastPageOf } from './lastPage.ts'

const page: LastPage = {
  look: 'a',
  chapter: 'c001',
  first: 1,
  last: 3,
  page: 0,
  pages: 9,
  starts: [
    { column: 1, top: 0 },
    { column: 2, top: 80.5 },
  ],
}
const local = new Map<string, string>()
beforeEach(() => {
  local.clear()
  vi.stubGlobal('localStorage', { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value) })
})
afterEach(() => vi.unstubAllGlobals())

test('每本书记自己的一页，后来的换掉以前的', () => {
  keepLastPage('a', page)
  keepLastPage('b', { ...page, page: 5 })
  keepLastPage('a', { ...page, page: 2 })
  expect(lastPageOf('a')?.page).toBe(2)
  expect(lastPageOf('b')?.page).toBe(5)
  expect(lastPageOf('c')).toBeNull()
})
test('只留最近读的几本，不会越存越多', () => {
  for (let i = 0; i < 50; i++) keepLastPage(`book-${i}`, page)
  expect(lastPageOf('book-0')).toBeNull()
  expect(lastPageOf('book-49')).toEqual(page)
  expect(JSON.parse([...local.values()][0] ?? '')).toHaveLength(30)
})
test('存的东西坏了、存不下，都当作没有，不影响打开书', () => {
  keepLastPage('a', page)
  const [key = ''] = local.keys()
  for (const bad of ['{', '{}', '[1,["a"]]', '[["a",{"page":"x"}]]']) {
    local.set(key, bad)
    expect(lastPageOf('a')).toBeNull()
  }
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw new Error('full')
    },
  })
  expect(() => keepLastPage('a', page)).not.toThrow()
})
