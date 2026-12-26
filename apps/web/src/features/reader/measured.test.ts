import { beforeEach, describe, expect, it } from 'vitest'
import { fitBefore } from './local.ts'
import { clearMeasured, discard, recall, record } from './measured.ts'

beforeEach(clearMeasured)

describe('量过的一份再用一次', () => {
  it('从同一个高度开始，栏数加上去就是结果', () => {
    record('a', 5, { column: 0, top: 57.6 }, { column: 2, top: 28.8 })
    expect(recall('a', 5, { column: 31, top: 57.6 })).toEqual({ column: 33, top: 28.8 })
    // 从中间排起，往前补的一份在负数的栏里
    record('a', 4, { column: -2, top: 0 }, { column: 0, top: 57.6 })
    expect(recall('a', 4, { column: 29, top: 0 })).toEqual({ column: 31, top: 57.6 })
  })
  it('高度差一点点、别的一份、别的排版，都不算', () => {
    record('a', 5, { column: 0, top: 57.6 }, { column: 2, top: 28.8 })
    expect(recall('a', 5, { column: 31, top: 57.61 })).toBeUndefined()
    expect(recall('a', 6, { column: 31, top: 57.6 })).toBeUndefined()
    expect(recall('b', 5, { column: 31, top: 57.6 })).toBeUndefined()
  })
  it('往前补的一份和后面之间留了空：记的是它自己停在哪里，不是后面从哪里开始', () => {
    // 这一份高 100，只能一行一行挪，凑不到正好 230
    const next = { column: 0, top: 230 }
    const fit = fitBefore(next, 30, 300, (top) => ({ column: 0, top: top + 100 }))
    if (!fit) throw new Error('没有找到')
    expect(fit.end.top).not.toBe(next.top)
    record('a', 2, fit.start, fit.end)
    expect(recall('a', 2, { column: 10, top: fit.start.top })?.top).toBe(fit.end.top)
  })
  it('对不上了就全部不算；只留最近几种排版', () => {
    record('a', 0, { column: 0, top: 0 }, { column: 1, top: 0 })
    expect(discard('a')).toBe(true)
    expect(recall('a', 0, { column: 0, top: 0 })).toBeUndefined()
    for (let i = 0; i < 8; i++) record(`s${i}`, 0, { column: 0, top: 0 }, { column: 1, top: 0 })
    expect(recall('s0', 0, { column: 0, top: 0 })).toBeUndefined()
    expect(recall('s7', 0, { column: 0, top: 0 })).toBeDefined()
  })
})
