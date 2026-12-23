import { describe, expect, test } from 'vitest'
import { narrate, waveOf } from '../../testing/narrate.ts'
import type { Placed } from './locate.ts'
import { type Pause, pausesOf, timesOf } from './pauses.ts'

describe('找停顿', () => {
  const lines = ['雨が降る', '夜になった', '静かだ']
  test('一句和一句中间的空白，两头都找得准', () => {
    const { words, starts, end } = narrate(lines)
    const found = pausesOf(waveOf(words, end + 1), 8000, 100)
    expect(found).toHaveLength(4)
    for (const [i, start] of starts.entries()) expect((found[i] as Pause)[1]).toBeCloseTo(100 + start, 1)
  })
  test('一直一样响，或者太短，就说没有', () => {
    expect(pausesOf(new Float32Array(8000), 8000)).toEqual([])
    expect(
      pausesOf(
        Float32Array.from({ length: 8000 }, (_, i) => Math.sin(i)),
        8000,
      ),
    ).toEqual([])
    expect(pausesOf(new Float32Array(3), 8000)).toEqual([])
  })
})
describe('每句从哪里开始', () => {
  const words = [0, 1, 2, 3, 4, 5].map((i) => ({ word: 'あ', from: i * 2, to: i * 2 + 1.5 }))
  const at = (n: number, to = n + 1): Placed => ({ state: 'sure', from: n * 2, to: to * 2 - 0.5, words: [n, to], like: 1 })
  const yes = () => true
  test('识别把开头提前到停顿里的，改到停顿结束的地方', () => {
    const [first, second] = timesOf([at(0), at(1)], yes, words, [[1.4, 2.4]], [2, 2])
    expect(first?.start).toBe(0)
    expect(second?.start).toBeCloseTo(2.35)
  })
  test('没有认定的没有时间，时间也不会倒退', () => {
    const list: Placed[] = [at(0), { ...at(1), state: 'ask' } as Placed, { state: 'none' }, at(3)]
    expect(timesOf(list, (n) => n !== 1, words, [], [2, 2, 2, 2]).map((t) => t.start)).toEqual([0, null, null, 6])
    const back = timesOf([at(2), at(1)], yes, words, [], [2, 2])
    expect(back[1]?.start).toBeGreaterThan(back[0]?.start ?? 99)
  })
  test('后面多念了原文里没有的，说得出这一句到哪里结束', () => {
    expect(timesOf([at(0), at(5)], yes, words, [], [2, 2]).map((t) => t.end)).toEqual([1.5, null])
    // 中间几句只是没认出来，不是多念的
    expect(timesOf([at(0), { state: 'none' }, at(5)], yes, words, [], [2, 6, 2]).map((t) => t.end)).toEqual([null, null, null])
  })
})
