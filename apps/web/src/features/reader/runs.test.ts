import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import type { ChapterBlock, Sentence } from '../../data/index.ts'
import { computeLayout } from '../../engine/layout.ts'
import { contentHash, covers, grown, lookOf, mergePinned, type Range, rangeAround, rangeOn, runWith, type Start, scrollLookOf, splitRuns, textWidth, WINDOW_THRESHOLD, windowForPage } from './runs.ts'

/** size 是词数。四个字算一个词 */
const block = (index: number, size = 100, style = 'body', text?: string): ChapterBlock => ({ key: `text-${index}`, type: 'text', style, sentences: [{ index, text: text ?? '雨'.repeat(size * 4), marks: [], words: [] } as unknown as Sentence] }) as ChapterBlock
const picture = (n: number) => ({ key: `image-${n}`, type: 'image', file: 'a.png', size: 'page', width: 800, height: 1200 }) as ChapterBlock
const blocks = Array.from({ length: 60 }, (_, i) => block(i))
const runs = splitRuns(blocks)

describe('一章拆成一份一份', () => {
  test('每份取够词数，一块不多一块不少', () => {
    expect(runs).toHaveLength(20)
    expect(runs[1]).toEqual({ key: 'text-3', from: 3, to: 6, first: 3, last: 5, size: 300 })
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.integer({ min: 0, max: 900 }), fc.constant('picture'), fc.constant('heading')), { maxLength: 80 }), (kinds) => {
        const all = kinds.map((k, i) => (typeof k === 'number' ? block(i, k) : k === 'picture' ? picture(i) : block(i, 5, 'heading')))
        const cut = splitRuns(all)
        expect(cut[0]?.from).toBe(0)
        expect(cut.at(-1)?.to).toBe(all.length)
        expect(cut.slice(1).map((r) => r.from)).toEqual(cut.slice(0, -1).map((r) => r.to))
        expect(new Set(cut.map((r) => r.key)).size).toBe(cut.length)
      }),
    )
  })
  test('标题和插图的上下有空，不在它们旁边断开', () => {
    const all = [block(0, 400), picture(1), block(2, 400), block(3, 5, 'heading'), block(4, 400), block(5, 400)]
    expect(splitRuns(all).map((r) => r.key)).toEqual(['text-0', 'text-5'])
  })
  test('改长了一段以后照原来的地方断开，别的几份不用重画', () => {
    const edited = blocks.map((b, i) => (i === 4 ? block(4, 900) : b))
    expect(splitRuns(edited, new Set(runs.map((r) => r.key))).map((r) => r.key)).toEqual(runs.map((r) => r.key))
    expect(splitRuns(edited).map((r) => r.key)).not.toEqual(runs.map((r) => r.key))
  })
  test('空的一章也有一份；找不到的句子是 -1', () => {
    expect(splitRuns([])).toEqual([{ key: 'empty', from: 0, to: 0, first: -1, last: -1, size: 0 }])
    expect(runWith(runs, 4)).toBe(1)
    expect(runWith(runs, -1)).toBe(-1)
    expect(runWith(runs, 999)).toBe(-1)
    expect(runWith(splitRuns([picture(0)]), 0)).toBe(-1)
  })
})

describe('先画哪几份', () => {
  /** 每份占一栏半：第 n 份从 1.5n 栏开始 */
  const starts: Start[] = runs.map((_, i) => ({ column: Math.floor(i * 1.5), top: i % 2 ? 300 : 0 }))
  test('翻页时只画停着的那一页上的几份', () => {
    expect(rangeOn(starts, 6, 7)).toEqual({ from: 4, to: 6 })
    expect(rangeOn(starts, 0, 1)).toEqual({ from: 0, to: 2 })
    // 前一份停在上一栏的底，这一份正好从顶上开始：前一份不用画
    expect(rangeOn(starts, 3, 3)).toEqual({ from: 2, to: 3 })
    // 从半栏开始的，前一份也在这一栏里
    expect(rangeOn(starts, 4, 4)).toEqual({ from: 2, to: 4 })
  })
  test('往下滚时前后各画一段，到头就停', () => {
    expect(rangeAround(runs, 10)).toEqual({ from: 9, to: 13 })
    expect(rangeAround(runs, 0).from).toBe(0)
    expect(rangeAround(runs, 19).to).toBe(20)
    expect(rangeAround(splitRuns(blocks.slice(0, 5)), 0)).toEqual({ from: 0, to: 2 })
  })
  test('一页上的字画全了没有：前一份、后一份都要看', () => {
    const range = { from: 4, to: 6 }
    const [start, end] = [starts[4], { column: 8, top: 120 }]
    expect(covers(range, 20, start, end, 6, 7)).toBe(true)
    expect(covers(range, 20, start, end, 8, 9)).toBe(false)
    expect(covers(range, 20, start, end, 4, 5)).toBe(false)
    // 从半栏开始画的，那一栏的上半截还缺着
    expect(covers({ from: 5, to: 6 }, 20, starts[5], end, 7, 7)).toBe(false)
    expect(covers({ from: 0, to: 20 }, 20, undefined, undefined, 0, 99)).toBe(true)
    expect(covers({ from: 0, to: 0 }, 20, undefined, undefined, 0, 0)).toBe(false)
  })
  test('不管从哪里开始、往哪边翻，每次只多一份，最后一定是整章', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), fc.nat(), fc.array(fc.constantFrom(-1, 0, 1), { minLength: 1 }), (total, n, turns) => {
        let range: Range = { from: n % total, to: (n % total) + 1 }
        for (let i = 0; i < total - 1; i++) {
          const next = grown(range, total, i, turns[i % turns.length])
          expect(range.from - next.from + next.to - range.to).toBe(1)
          range = next
        }
        expect(range).toEqual({ from: 0, to: total })
        expect(grown(range, total, 0)).toEqual(range)
      }),
    )
  })
  test('等着往哪边翻，就先画哪一边', () => {
    expect(grown({ from: 4, to: 6 }, 20, 0, -1)).toEqual({ from: 3, to: 6 })
    expect(grown({ from: 4, to: 6 }, 20, 2, 1)).toEqual({ from: 4, to: 7 })
  })
})

test('窗口、字号、字体、注音、资料空间或正文内容变了，就不算同一种排版（同长改字、插图尺寸变化也会失效）', () => {
  const layout = computeLayout({ width: 1180, height: 820, open: false, paged: true, zoom: 0, ruby: true, ratio: 0.4 })
  const baseSig = contentHash(blocks)
  const look = lookOf(layout, 'serif/true', runs, { space: 'guest', content: baseSig })
  expect(look.startsWith('r3/')).toBe(true)
  expect(lookOf({ ...layout }, 'serif/true', splitRuns([...blocks]), { space: 'guest', content: contentHash([...blocks]) })).toBe(look)
  // 同长度改字：runs 长度与句数完全不变，但 contentHash 必须变化
  const sameLenEdited = blocks.map((b, i) => (i === 5 ? block(5, 100, 'body', '雪'.repeat(400)) : b))
  expect(contentHash(sameLenEdited)).not.toBe(baseSig)
  // 插图尺寸改变：同块数与同文件名，contentHash 必须变化
  const imgA = [picture(0)]
  const imgB = [{ ...picture(0), height: 900 } as ChapterBlock]
  expect(contentHash(imgA)).not.toBe(contentHash(imgB))
  // 注音标记改变：contentHash 必须变化
  const withRuby: ChapterBlock[] = [{ key: 'text-0', type: 'text', style: 'body', sentences: [{ index: 0, text: '雨', marks: [{ at: [0, 1], type: 'ruby', value: 'あめ' }], words: [] } as unknown as Sentence] }]
  const diffRuby: ChapterBlock[] = [{ key: 'text-0', type: 'text', style: 'body', sentences: [{ index: 0, text: '雨', marks: [{ at: [0, 1], type: 'ruby', value: 'う' }], words: [] } as unknown as Sentence] }]
  expect(contentHash(withRuby)).not.toBe(contentHash(diffRuby))
  // 解释回来重新切过词：只有假名的不变；汉字上的注音变了，contentHash 才变
  const recut = (text: string, reading?: string): ChapterBlock[] => {
    const cut = [{ at: [0, 1] }, { at: [1, 2] }]
    const s = { index: 0, text, marks: [], ...(reading === undefined ? { words: cut } : { words: [{ at: [0, 2], reading }], cut, recuts: [{ at: [0, 2], words: [] }] }) }
    return [{ key: 'text-0', type: 'text', style: 'body', sentences: [s as unknown as Sentence] }]
  }
  expect(contentHash(recut('くち', 'くち'))).toBe(contentHash(recut('くち')))
  expect(contentHash(recut('雪乃', 'ゆきの'))).not.toBe(contentHash(recut('雪乃')))

  const others = [
    lookOf(computeLayout({ width: 820, height: 1180, open: false, paged: true, zoom: 0, ruby: true, ratio: 0.4 }), 'serif/true', runs, { space: 'guest', content: baseSig }),
    lookOf({ ...layout, fontSize: layout.fontSize + 2 }, 'serif/true', runs, { space: 'guest', content: baseSig }),
    lookOf(layout, 'sans/true', runs, { space: 'guest', content: baseSig }),
    lookOf(layout, 'serif/false', runs, { space: 'guest', content: baseSig }),
    lookOf(layout, 'serif/true', runs, { space: 'user-1', content: baseSig }),
    lookOf(layout, 'serif/true', splitRuns(sameLenEdited), { space: 'guest', content: contentHash(sameLenEdited) }),
    lookOf(layout, 'serif/true', splitRuns([...blocks.slice(1), block(200, 101)]), { space: 'guest', content: baseSig }),
  ]
  expect(new Set([look, ...others]).size).toBe(8)
})

describe('版心一样就共用一份排版', () => {
  const at = (panel: number, more: Partial<Parameters<typeof computeLayout>[0]> = {}) => computeLayout({ width: 1440, height: 900, open: true, paged: true, zoom: 0, ruby: true, ratio: panel / 1440, ...more })
  const lookAt = (layout: ReturnType<typeof computeLayout>, style = 'serif/true') => lookOf(layout, style, runs, { space: 'guest', content: contentHash(blocks) })
  test('1440 × 900、默认字号、一栏：解析宽 380、400、450 时版心都是 690，边距不一样也算同一种', () => {
    const three = [380, 400, 450].map((w) => at(w))
    expect(three.map((l) => l.panel)).toEqual([380, 400, 450])
    expect(three.map(textWidth)).toEqual([690, 690, 690])
    expect(new Set(three.map((l) => l.pad)).size).toBe(3)
    expect(new Set(three.map((l) => lookAt(l))).size).toBe(1)
  })
  test('版心的宽、高，栏数，字号，行距，字体和注音，只要一样不同就不共用', () => {
    const base = at(400)
    const others = [at(620), at(400, { height: 860 }), at(400, { open: false }), at(400, { zoom: 1 }), { ...base, lineHeight: base.lineHeight + 0.1 }]
    const all = [lookAt(base), ...others.map((l) => lookAt(l)), lookAt(base, 'sans/true'), lookAt(base, 'serif/false')]
    expect(textWidth(at(620))).not.toBe(690)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('长章有界挂载窗口与固定块合并', () => {
  const longBlocks = Array.from({ length: 240 }, (_, i) => block(i))
  const longRuns = splitRuns(longBlocks)
  const longStarts: Start[] = longRuns.map((_, i) => ({ column: Math.floor(i * 1.5), top: i % 2 ? 260 : 0 }))

  test('长章超过阈值，按当前页前后 2 页计算有界挂载窗口，支持前缀部分已测 starts', () => {
    expect(longRuns.length).toBeGreaterThan(WINDOW_THRESHOLD)
    const win = windowForPage(longStarts, longRuns.length, 20, 2, 2)
    expect(win.to - win.from).toBeGreaterThan(0)
    expect(win.to - win.from).toBeLessThan(14)
    expect(windowForPage(longStarts, longRuns.length, 0, 2, 2).from).toBe(0)
    // 前缀部分已测时不越界、不抛出
    const partial: (Start | undefined)[] = longStarts.slice(0, 10)
    partial[10] = undefined
    const pWin = windowForPage(partial, longRuns.length, 2, 2, 1)
    expect(pWin.to).toBeLessThanOrEqual(10)
  })

  test('mergePinned 就近并入相邻固定块、远端块放进 extra 而不撑开整章', () => {
    const merged = mergePinned({ from: 20, to: 26 }, [19, 26, 0, 55, 55, -1, 999], longRuns.length)
    expect(merged.range).toEqual({ from: 19, to: 27 })
    expect(merged.extra).toEqual([0, 55])
  })

  test('runWith 二分查找覆盖长章全部句号与含纯图块回退', () => {
    for (let s = 0; s < longBlocks.length; s++) {
      const idx = runWith(longRuns, s)
      expect(idx).toBeGreaterThanOrEqual(0)
      const r = longRuns[idx]
      expect(s).toBeGreaterThanOrEqual(r?.first ?? -1)
      expect(s).toBeLessThanOrEqual(r?.last ?? -1)
    }
    const mixed = [
      { key: 'a', from: 0, to: 1, first: 0, last: 5, size: 100 },
      { key: 'img', from: 1, to: 2, first: -1, last: -1, size: 40 },
      { key: 'b', from: 2, to: 3, first: 6, last: 12, size: 100 },
    ]
    expect(runWith(mixed, 0)).toBe(0)
    expect(runWith(mixed, 9)).toBe(2)
    expect(runWith(mixed, 99)).toBe(-1)
  })
})

describe('往下滚时换不换排版', () => {
  const at = (width: number, more: { open?: boolean; ratio?: number; zoom?: number; ruby?: boolean; paged?: boolean } = {}) => computeLayout({ width, height: 960, open: false, paged: false, zoom: 0, ruby: true, ratio: 0.3, ...more })
  const look = (layout: ReturnType<typeof computeLayout>, style = 'serif/true', content = 'a') => scrollLookOf(layout, style, content)
  test('两边的留白够让出右栏时，开合解析、右栏宽几像素都还是同一种', () => {
    const closed = at(1920)
    // 右栏的宽度是单数、双数都一样
    for (const ratio of [0.25, 0.2505, 0.28, 0.2917, 0.3, 0.38]) {
      const open = at(1920, { open: true, ratio })
      expect(open.width).toBeLessThan(closed.width)
      expect(textWidth(open)).toBe(textWidth(closed))
      expect(look(open)).toBe(look(closed))
    }
  })
  test('行宽真的变了、换了字号、字体、注音或改了字，就是另一种', () => {
    const base = look(at(1440))
    expect(look(at(1440, { open: true, ratio: 0.36 }))).not.toBe(base)
    expect(look(at(1440, { zoom: 1 }))).not.toBe(base)
    expect(look(at(1440), 'sans/true')).not.toBe(base)
    expect(look(at(1440), 'serif/false')).not.toBe(base)
    expect(look(at(1440), 'serif/true', 'b')).not.toBe(base)
  })
})
