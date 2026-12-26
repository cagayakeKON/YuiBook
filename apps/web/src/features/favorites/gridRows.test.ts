import { describe, expect, it } from 'vitest'
import type { FavoriteView } from '../../data/index.ts'
import { buildDualBlocks, dualVisualRows, segmentBySource, stepInRows } from './gridRows.ts'

function item(id: string, kind: 'word' | 'sentence' | 'grammar', source: { from: 'book'; bookId: string } | { from: 'own' } | { from: 'lookup' }, by?: string): FavoriteView {
  return {
    id,
    kind,
    text: id,
    lang: 'ja',
    reading: '',
    meaning: '',
    detail: '',
    sentence: '',
    bookTitle: source.from === 'book' ? `Book ${source.bookId}` : '',
    unusual: false,
    notesDiffer: false,
    record: {
      id,
      kind,
      text: id,
      lang: 'ja',
      explainLang: 'zh-Hans',
      tags: [],
      createdAt: 1,
      updatedAt: 1,
      source: source.from === 'book' ? { from: 'book', bookId: source.bookId, sentenceId: 's1' } : { from: source.from },
      ...(by ? { by } : {}),
    },
  } as unknown as FavoriteView
}

function flattenIds(list: readonly FavoriteView[]): string[] {
  return buildDualBlocks(list).flatMap((b) => {
    if (b.type === 'pair-single') return [b.left.items[0]?.id ?? '', b.right.items[0]?.id ?? '']
    if (b.type === 'full-single') return [b.segment.items[0]?.id ?? '']
    return [...b.pairs.map((x) => x.id), ...(b.tail ? [b.tail.id] : [])]
  })
}

describe('手机双列配对与分段布局 (gridRows)', () => {
  it('空列表和单条列表不产生孤立格', () => {
    expect(buildDualBlocks([])).toEqual([])
    const one = [item('a', 'word', { from: 'book', bookId: 'b1' })]
    const blocks = buildDualBlocks(one)
    expect(blocks.map((b) => b.type)).toEqual(['full-single'])
    expect(flattenIds(one)).toEqual(['a'])
  })

  it('三本书各一句：前两本并排配对，第三本通栏，顺序完全不变', () => {
    const list = [item('s1', 'sentence', { from: 'book', bookId: 'yume' }), item('s2', 'sentence', { from: 'book', bookId: 'neko' }), item('s3', 'sentence', { from: 'book', bookId: 'alice' })]
    const blocks = buildDualBlocks(list)
    expect(blocks.map((b) => b.type)).toEqual(['pair-single', 'full-single'])
    expect(flattenIds(list)).toEqual(['s1', 's2', 's3'])
    const rows = dualVisualRows(blocks)
    expect(rows).toEqual([[0, 1], [2]])
    expect(stepInRows('ArrowDown', 1, rows)).toBe(2)
    expect(stepInRows('ArrowUp', 2, rows)).toBe(0)
  })

  it('同书 11 个单词：5 对并排 + 第 11 条通栏无中线', () => {
    const list = Array.from({ length: 11 }, (_, i) => item(`w${i}`, 'word', { from: 'book', bookId: 'yume' }))
    const blocks = buildDualBlocks(list)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('group')
    if (blocks[0]?.type === 'group') {
      expect(blocks[0].pairs).toHaveLength(10)
      expect(blocks[0].tail?.id).toBe('w10')
    }
    expect(flattenIds(list)).toEqual(list.map((x) => x.id))
    const rows = dualVisualRows(blocks)
    expect(rows).toHaveLength(6)
    expect(rows[5]).toEqual([10])
    expect(stepInRows('ArrowDown', 9, rows)).toBe(10)
    expect(stepInRows('ArrowUp', 10, rows)).toBe(8)
  })

  it('不同类型的相邻单条不强行配对，跨书重复出现不跨段合并', () => {
    const list = [item('w1', 'word', { from: 'book', bookId: 'b1' }), item('s1', 'sentence', { from: 'book', bookId: 'b2' }), item('w2', 'word', { from: 'book', bookId: 'b1' })]
    expect(segmentBySource(list)).toHaveLength(3)
    expect(buildDualBlocks(list).map((b) => b.type)).toEqual(['full-single', 'full-single', 'full-single'])
    expect(flattenIds(list)).toEqual(['w1', 's1', 'w2'])
  })

  it('自己添加、查询与外部应用各自保留来源区分，同类型单条可并排', () => {
    const list = [item('own1', 'word', { from: 'own' }), item('lu1', 'word', { from: 'lookup' }), item('mcp1', 'word', { from: 'own' }, 'Claude')]
    expect(segmentBySource(list).map((s) => s.source)).toEqual(['from:own', 'from:lookup', 'by:Claude'])
    expect(buildDualBlocks(list).map((b) => b.type)).toEqual(['pair-single', 'full-single'])
    expect(flattenIds(list)).toEqual(['own1', 'lu1', 'mcp1'])
  })
})
