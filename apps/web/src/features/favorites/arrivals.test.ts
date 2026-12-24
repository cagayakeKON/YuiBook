import { type FavoriteRecord, recordSchemas } from '@yuibook/shared'
import { describe, expect, test } from 'vitest'
import { put } from '../../data/commands/core.ts'
import { type Arrival, arrival } from './arrivals.ts'

const NOW = 1_000_000_000
const favorite = (text: string, change: Partial<FavoriteRecord> = {}) => put('favorites', recordSchemas.favorites.parse({ id: text, kind: 'word', lang: 'ja', text, source: { from: 'own' }, createdAt: NOW, updatedAt: NOW, by: 'Claude', ...change }))
const { by: _, ...mine } = favorite('自').record as FavoriteRecord

describe('外面的 AI 存了东西，说一声', () => {
  test('数它刚存的；自己另一台设备上存的、别的记录，不算', () => {
    const own = put('favorites', mine)
    expect(arrival([favorite('秋'), own, favorite('冬'), put('notes', { id: '秋', v: 1, updatedAt: NOW, text: '记' })], null, NOW)).toEqual({ by: 'Claude', at: NOW, count: 2, words: true })
    expect(arrival([own], null, NOW)).toBeNull()
  })
  test('以前存的、后来又改过的、删掉的，不说', () => {
    const before = NOW - 10 * 60_000
    expect(arrival([favorite('秋', { createdAt: before, updatedAt: before }), favorite('冬', { updatedAt: NOW + 1 }), { collection: 'favorites', id: '夏', record: null }], null, NOW)).toBeNull()
  })
  test('一个一个存的接着数，隔久了或者换了一个 AI 就重新数；有一句整句，就不说是单词', () => {
    const first = arrival([favorite('秋')], null, NOW) as Arrival
    expect(arrival([favorite('冬', { kind: 'sentence' })], first, NOW + 5000)).toMatchObject({ count: 2, words: false })
    expect(arrival([favorite('冬')], first, NOW + 30_000)).toMatchObject({ count: 1 })
    expect(arrival([favorite('冬', { by: 'ChatGPT' })], first, NOW + 5000)).toMatchObject({ by: 'ChatGPT', count: 1 })
  })
})
