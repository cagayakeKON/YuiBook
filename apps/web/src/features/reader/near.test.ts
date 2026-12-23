import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import type { ChapterBlock, Sentence } from '../../data/index.ts'
import { blockOf, reach } from './near.ts'

const block = (index: number, size: number): ChapterBlock => ({ key: `text-${index}`, type: 'text', style: 'body', sentences: [{ index, text: '雨'.repeat(size) } as Sentence] }) as ChapterBlock
const picture = { key: 'image', type: 'image', file: 'a.png', size: 'page', width: 800, height: 1200 } as ChapterBlock
const START = { chapter: 'c001', from: 5, to: 6 }

describe('点开一句时只画附近的几段', () => {
  const blocks = Array.from({ length: 11 }, (_, i) => block(i, 100))
  test('往前往后各取够字数', () => {
    expect(blockOf(blocks, 5)).toBe(5)
    expect(reach(blocks, START, 200, 300)).toEqual({ chapter: 'c001', from: 3, to: 9 })
  })
  test('到了章首和章末就停。章末记成无穷大，后来多出来的段落也算在里面', () => {
    expect(reach(blocks, START, 9999, 9999)).toEqual({ chapter: 'c001', from: 0, to: Number.POSITIVE_INFINITY })
  })
  test('插图没有字，也占地方', () => {
    expect(reach([picture, picture, block(0, 10)], { chapter: 'c001', from: 2, to: 3 }, 300, 0)).toMatchObject({ from: 1 })
  })
  test('不管一段多长，每次都会往外伸，直到整章', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 3000 }), { minLength: 1, maxLength: 60 }), fc.nat(), (sizes, n) => {
        const all = sizes.map((size, i) => block(i, size))
        const at = n % all.length
        let range = { chapter: 'c001', from: at, to: at + 1 }
        for (let i = 0; i <= all.length; i++) {
          const next = reach(all, range)
          expect(next.from).toBeLessThanOrEqual(Math.max(0, range.from - 1))
          expect(next.to).toBeGreaterThanOrEqual(Math.min(all.length, range.to + 1))
          range = next
        }
        expect(range).toMatchObject({ from: 0, to: Number.POSITIVE_INFINITY })
      }),
    )
  })
})
