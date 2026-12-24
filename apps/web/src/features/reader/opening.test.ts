import { describe, expect, test } from 'vitest'
import type { ChapterBlock, LastPage, Sentence } from '../../data/index.ts'
import { computeLayout } from '../../engine/layout.ts'
import { lookOf, sliceAt } from './opening.ts'

const block = (index: number, size = 100): ChapterBlock => ({ key: `text-${index}`, type: 'text', style: 'body', sentences: [{ index, text: '雨'.repeat(size) } as Sentence] }) as ChapterBlock
const blocks = Array.from({ length: 200 }, (_, i) => block(i))
const seen: LastPage = { look: 'a', chapter: 'c001', first: 100, last: 103, from: 98, to: 104, page: 12, column: 1, top: 80, pages: 40 }
const ask = (change: Partial<Parameters<typeof sliceAt>[0]>) => sliceAt({ chapter: 'c001', blocks, at: 101, paged: true, look: 'a', last: seen, ...change })

describe('打开书的动画里只画眼前的几段', () => {
  test('排版没变，就从上次那一页开头的地方画起', () => {
    expect(ask({})).toEqual({ from: 98, to: 104, skipped: 12, start: { column: 1, top: 80 }, pages: 40, blank: false })
  })
  test('换了排版、换了章、停在别的页上，上次那一页都不能用：先空着，不画错地方', () => {
    const blank = { from: 0, to: 0, skipped: 1, start: null, pages: null, blank: true }
    expect(ask({ look: 'b' })).toEqual(blank)
    expect(ask({ chapter: 'c002' })).toEqual(blank)
    expect(ask({ at: 104 })).toEqual(blank)
    expect(ask({ last: null })).toEqual(blank)
  })
  test('在章首附近或者还在扉页，就从章首画起，不用知道上次的那一页', () => {
    for (const at of [-1, 0, 5]) expect(ask({ at, last: null })).toMatchObject({ from: 0, skipped: 0, start: null, blank: false })
    expect(ask({ at: 5, last: null })?.to).toBeGreaterThan(5)
    expect(ask({ at: 5, last: null })?.to).toBeLessThan(40)
  })
  test('往下滚时前后各画一段', () => {
    const slice = ask({ paged: false, last: null })
    expect(slice).toMatchObject({ skipped: 0, start: null, blank: false })
    expect(slice?.from).toBeLessThan(101)
    expect(slice?.from).toBeGreaterThan(80)
    expect(slice?.to).toBeGreaterThan(102)
  })
  test('一章很短，就直接画整章', () => {
    expect(ask({ blocks: blocks.slice(0, 8), at: 3, last: null })).toBeNull()
    expect(ask({ blocks: blocks.slice(0, 8), at: 3, last: null, paged: false })).toBeNull()
  })
})
test('窗口、字号、字体、注音或者正文变了，就不算同一种排版', () => {
  const layout = computeLayout({ width: 1180, height: 820, open: false, paged: true, zoom: 0, ruby: true, ratio: 0.4 })
  const look = lookOf(layout, 'serif/true', blocks)
  expect(lookOf({ ...layout }, 'serif/true', [...blocks])).toBe(look)
  const others = [
    lookOf(computeLayout({ width: 820, height: 1180, open: false, paged: true, zoom: 0, ruby: true, ratio: 0.4 }), 'serif/true', blocks),
    lookOf({ ...layout, fontSize: layout.fontSize + 2 }, 'serif/true', blocks),
    lookOf(layout, 'sans/true', blocks),
    lookOf(layout, 'serif/false', blocks),
    lookOf(layout, 'serif/true', [...blocks.slice(1), block(200, 101)]),
  ]
  expect(new Set([look, ...others]).size).toBe(6)
})
