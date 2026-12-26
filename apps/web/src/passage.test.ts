import { describe, expect, it } from 'vitest'
import { eased, flight } from './passage.ts'

const numbers = (s = '') => [...s.matchAll(/-?[\d.]+/g)].map(Number)

describe('封面飞过去', () => {
  it('曲线从 0 到 1，一直往前，先快后慢', () => {
    const at = Array.from({ length: 21 }, (_, i) => eased(i / 20))
    expect(at[0]).toBe(0)
    expect(at.at(-1)).toBe(1)
    at.slice(1).forEach((x, i) => {
      expect(x).toBeGreaterThanOrEqual(at[i] ?? 0)
    })
    expect(eased(0.5)).toBeGreaterThan(0.75)
  })
  it('从封面的位置开始，正好停在扉页的位置', () => {
    const from = { x: 40, y: 500, width: 100, height: 150 }
    const to = { x: 0, y: 20, width: 600, height: 780 }
    const { frame } = flight(from, to, to, [])
    expect(numbers(frame[0])).toEqual([40, 480, Number((100 / 600).toFixed(5)), Number((150 / 780).toFixed(5))])
    expect(numbers(frame.at(-1))).toEqual([0, 0, 1, 1])
  })
  it('里面的画一直盖满外框，也没有压扁', () => {
    const from = { x: 0, y: 0, width: 100, height: 150 }
    const to = { x: 0, y: 0, width: 600, height: 700 }
    const picture = { width: 100, height: 150 }
    const { frame, copies } = flight(from, to, to, [picture])
    frame.forEach((f, i) => {
      const [, , fx = 0, fy = 0] = numbers(f)
      const [cx = 0, cy = 0] = numbers(copies[0]?.[i])
      // 画出来有多大：画的大小 × 自己的缩放 × 外框的缩放
      const [wide, tall] = [picture.width * cx * fx, picture.height * cy * fy]
      expect(wide / tall).toBeCloseTo(picture.width / picture.height, 2)
      expect(wide).toBeGreaterThan(to.width * fx - 0.5)
      expect(tall).toBeGreaterThan(to.height * fy - 0.5)
    })
  })
})
