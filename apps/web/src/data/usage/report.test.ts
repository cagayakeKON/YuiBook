import { describe, expect, test } from 'vitest'
import { sumOf, type UsageRow } from './index.ts'
import { type Look, reportOf, slotsOf } from './report.ts'

const NOW = new Date(2026, 11, 23, 22).getTime()
const row = (day: string, more: Partial<UsageRow> = {}): UsageRow => ({ id: `${day}${JSON.stringify(more)}`, day, use: 'speech', model: 'a/tts', bookId: 'b1', ...sumOf([]), requests: 1, ...more })
const look = (more: Partial<Look> = {}): Look => ({ span: 'week', by: 'money', use: null, slot: null, now: NOW, ...more })

test('7 天、30 天到今天为止；12 个月跨过一年', () => {
  expect(slotsOf('week', NOW)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'])
  expect(slotsOf('month', NOW)).toHaveLength(30)
  expect(slotsOf('month', NOW)[0]).toBe('2026-11-24')
  expect(slotsOf('year', NOW)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
  // 31 号往回数，不会跳过没有 31 号的月份
  expect(slotsOf('year', new Date(2027, 2, 31).getTime())).toContain('2027-02')
})

describe('一段时间的数字', () => {
  const rows = [
    row('2026-12-23', { cost: 0.2, input: 10, output: 90 }),
    row('2026-12-23', { use: 'hear', model: 'nova-3', cost: 1.9, seconds: 7200 }),
    row('2026-12-20', { use: 'decide', model: 'a/d', cost: 0.01, input: 500, output: 5, bookId: 'b2' }),
    row('2026-12-20', { cost: 0.1, input: 5, output: 45, bookId: null }),
    row('2026-12-01', { cost: 5, input: 1, output: 1 }),
    row('2025-06-01', { cost: 100 }),
  ]
  test('每一根、合计、每种用途对得上，外面的不算', () => {
    const r = reportOf(rows, look())
    expect(r.parts.speech).toEqual([0, 0, 0, 0.1, 0, 0, 0.2])
    expect(r.parts.hear.at(-1)).toBe(1.9)
    expect(r.total.cost).toBeCloseTo(2.21)
    expect(r.uses.speech.cost).toBeCloseTo(0.3)
    const all = Object.values(r.parts).flat()
    expect(all.reduce((a, b) => a + b)).toBeCloseTo(r.total.cost)
    expect(reportOf(rows, look({ span: 'month' })).total.cost).toBeCloseTo(7.21)
    expect(reportOf(rows, look({ span: 'year' })).parts.speech.at(-1)).toBeCloseTo(5.3)
  })
  test('按 token 看，语音识别是 0，不进合计', () => {
    const r = reportOf(rows, look({ by: 'tokens' }))
    expect(r.parts.hear.every((n) => n === 0)).toBe(true)
    expect(r.parts.speech).toEqual([0, 0, 0, 50, 0, 0, 100])
    expect(r.total.input + r.total.output).toBe(655)
    expect(r.models.map((m) => m.model)).toEqual(['a/d', 'a/tts', 'nova-3'])
  })
  test('点一天，数字都是那一天的，柱子不变；只看一种时，按钮上的数字不变', () => {
    const day = reportOf(rows, look({ slot: '2026-12-20' }))
    expect(day.total.cost).toBeCloseTo(0.11)
    expect(day.books.map((b) => b.bookId)).toEqual([null, 'b2'])
    expect(day.parts.speech.at(-1)).toBe(0.2)
    const one = reportOf(rows, look({ use: 'speech' }))
    expect(one.total.cost).toBeCloseTo(0.3)
    expect(one.uses.hear.cost).toBe(1.9)
    expect(one.models).toHaveLength(1)
  })
  test('只是再听了一遍的，不算用过这个模型，也不算进书里', () => {
    const r = reportOf([row('2026-12-23', { requests: 0, reused: 3, savedCost: 0.1 })], look())
    expect(r.models).toEqual([])
    expect(r.books).toEqual([])
    expect(r.total).toMatchObject({ reused: 3, savedCost: 0.1 })
  })
})
