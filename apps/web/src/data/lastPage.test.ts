import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { flushLastPages, keepLastPage, type LastPage, lastPageOf } from './lastPage.ts'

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

test('浏览器环境下连续翻页合并落盘，flushLastPages 可立即落盘，超配额自动裁剪旧条目', () => {
  vi.useFakeTimers()
  const listeners = new Map<string, () => void>()
  vi.stubGlobal('window', { addEventListener: (name: string, fn: () => void) => listeners.set(name, fn) })
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (name: string, fn: () => void) => listeners.set(name, fn) })
  let writes = 0
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes++
      local.set(key, value)
    },
  })
  try {
    keepLastPage('fast', { ...page, page: 1 })
    keepLastPage('fast', { ...page, page: 2 })
    keepLastPage('fast', { ...page, page: 3 })
    expect(writes).toBe(0)
    expect(lastPageOf('fast')?.page).toBe(3)
    vi.advanceTimersByTime(300)
    expect(writes).toBe(1)
    expect(lastPageOf('fast')?.page).toBe(3)

    keepLastPage('fast', { ...page, page: 4 })
    expect(writes).toBe(1)
    flushLastPages()
    expect(writes).toBe(2)
    expect(lastPageOf('fast')?.page).toBe(4)

    // 单条目超大 starts 触发容量上限保护，裁剪旧条目但保留最新一本书
    const hugeStarts = Array.from({ length: 6000 }, (_, i) => ({ column: i, top: 12.5 }))
    keepLastPage('old-huge', { ...page, starts: hugeStarts }, { immediate: true })
    keepLastPage('new-huge', { ...page, page: 9, starts: hugeStarts }, { immediate: true })
    expect(lastPageOf('new-huge')?.page).toBe(9)
    expect(lastPageOf('old-huge')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})
