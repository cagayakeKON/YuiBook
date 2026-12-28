import { expect, test } from 'vitest'
import { barsOf, clock, clockTenths, playbackRange } from './time.ts'

test('录音跨过 43:22 的章界仍从文件开头计时，AI 朗读保留本章范围', () => {
  const time = { starts: [0, 2565, 2602, 3661, 18000], duration: 25800 }
  const whole = playbackRange(time)
  expect(whole).toEqual({ first: 0, count: 5, start: 0, end: 25800 })
  expect(clock(whole.end - whole.start)).toBe('7:10:00')
  expect(clock(3661 - whole.start)).toBe('1:01:01')
  expect(playbackRange(time, { from: 2, count: 2 })).toEqual({ first: 2, count: 2, start: 2602, end: 18000 })
  expect(playbackRange(time, { from: 4, count: 1 }).end).toBe(time.duration)
})

test.each([
  [0, '0:00'],
  [59.99, '0:59'],
  [196.3, '3:16'],
  [3599, '59:59'],
  [3600, '1:00:00'],
  [25800.3, '7:10:00'],
])('%d 秒写成 %s', (s, text) => {
  expect(clock(s)).toBe(text)
})
test.each([
  [12.5, '0:12.5'],
  [59.96, '1:00.0'],
  [61.04, '1:01.0'],
])('校对时 %d 秒写成 %s', (s, text) => {
  expect(clockTenths(s)).toBe(text)
})
test.each([38, 82, 90, 91, 215])('轨道变窄或恢复时，%i 句仍逐段覆盖到最后一句', (count) => {
  const timeline = { starts: Array.from({ length: count + 3 }, (_, i) => i * 1.5), duration: (count + 3) * 1.5 }
  for (const width of [1, 56, 188, 224, 326, 912]) {
    const bars = barsOf(timeline, 3, count, width)
    expect(bars.length).toBeGreaterThan(0)
    expect(bars.length).toBeLessThanOrEqual(Math.max(1, Math.floor(width / 4)))
    expect(bars[0]?.from).toBe(3)
    expect(bars.at(-1)?.to).toBe(count + 3)
    expect(bars.every((b, i) => b.to > b.from && (!i || b.from === bars[i - 1]?.to))).toBe(true)
  }
})
test('时间轴：句子不多时一句一段，太多时几句合成一段，一句也不漏', () => {
  const time = (n: number) => ({ starts: Array.from({ length: n }, (_, i) => i * 2), duration: n * 2 })
  expect(barsOf(time(10), 4, 3)).toEqual([
    { from: 4, to: 5 },
    { from: 5, to: 6 },
    { from: 6, to: 7 },
  ])
  const bars = barsOf(time(3000), 1000, 1200)
  expect(bars.length).toBeLessThanOrEqual(240)
  expect(bars[0]?.from).toBe(1000)
  expect(bars.at(-1)?.to).toBe(2200)
  expect(bars.every((b, i) => i === 0 || b.from === bars[i - 1]?.to)).toBe(true)
  expect(barsOf(time(3), 3, 0)).toEqual([])
})
