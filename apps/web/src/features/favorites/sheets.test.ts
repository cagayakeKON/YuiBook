import type { FavoriteKind } from '@yuibook/shared'
import { describe, expect, test } from 'vitest'
import type { FavoriteView } from '../../data/index.ts'
import { inOrder, sheetsOf } from './sheets.ts'

/** 只写分张用得到的几样 */
const entry = (id: string, kind: FavoriteKind, from: { book?: string; title?: string; by?: string; own?: boolean }, sample = false) =>
  ({
    id,
    kind,
    ...(from.book ? { book: { id: from.book } } : {}),
    bookTitle: from.title ?? '',
    record: { sample, ...(from.by ? { by: from.by } : {}), source: { from: from.own ? 'own' : 'lookup' } },
  }) as unknown as FavoriteView
const list = [entry('1', 'grammar', { book: 'yume' }), entry('2', 'word', { own: true }), entry('3', 'word', { book: 'yume' }, true), entry('4', 'sentence', { book: 'yume' }), entry('5', 'grammar', { book: 'yume' }, true), entry('6', 'word', { by: 'Claude' })]
const shape = (order: 'recent' | 'book') => sheetsOf(list, order).map((s) => [s.key, s.sections.map((x) => [x.kind, x.list.map((v) => v.id).join(''), x.start])])

describe('收藏分成几张纸', () => {
  test('新存的在前：一本书一张，刚存的那一种排在最上面，第一条总是新加的', () => {
    expect(shape('recent')).toEqual([
      [
        'yume',
        [
          ['grammar', '15', 0],
          ['word', '3', 2],
          ['sentence', '4', 3],
        ],
      ],
      ['~own', [['word', '2', 4]]],
      ['~Claude', [['word', '6', 5]]],
    ])
    expect(inOrder(sheetsOf(list, 'recent')).map((v) => v.id)).toEqual(['1', '5', '3', '4', '2', '6'])
  })
  test('照书里的顺序：每张纸都是单词、句子、语法', () => {
    expect(shape('book')[0]).toEqual([
      'yume',
      [
        ['word', '3', 0],
        ['sentence', '4', 1],
        ['grammar', '15', 2],
      ],
    ])
  })
  test('数得出几条是示例；书不在了，按存着的书名放在一起，不和别的混', () => {
    expect(sheetsOf(list, 'recent')[0]).toMatchObject({ count: 4, samples: 2 })
    const gone = [entry('a', 'word', { title: '甲' }), entry('b', 'word', { title: '乙' }), entry('c', 'word', { title: '甲' })]
    expect(sheetsOf(gone, 'recent').map((s) => s.count)).toEqual([2, 1])
  })
  test('一条都没有，也不出错', () => {
    expect(sheetsOf([], 'recent')).toEqual([])
    expect(inOrder([])).toEqual([])
  })
})
