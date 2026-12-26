import { describe, expect, test } from 'vitest'
import { anchors, within } from './place.ts'

const rows = [-300, -20, 90, 200, 310, 420, 900].map((top, i) => ({ id: `r${i}`, top }))
const ids = (prefer: string | null) => anchors(rows, 820, prefer).map((r) => r.id)

describe('重新排版时放回谁', () => {
  test('正在看的那一条还在眼前，就是它，旁边的排在后面', () => {
    expect(ids('r4')).toEqual(['r4', 'r3', 'r5', 'r2', 'r1'])
  })
  test('没有在看的，或者已经滚走了，用最上面完整的那一条', () => {
    expect(ids(null)[0]).toBe('r2')
    expect(ids('r0')[0]).toBe('r2')
    expect(ids('r6')[0]).toBe('r2')
    expect(ids('没有这一条')[0]).toBe('r2')
  })
  test('只露出半条、一条都没有，也不出错', () => {
    expect(anchors([{ id: 'a', top: -30 }], 820, null)).toEqual([{ id: 'a', top: -30 }])
    expect(anchors([], 820, 'a')).toEqual([])
  })
})
describe('放回什么高度', () => {
  test('还看得见就一点都不动，贴着下边、伸到上边的也一样', () => {
    for (const top of [-30, 0, 400, 770]) expect(within(top, 220, 820)).toBe(top)
  })
  test('转成横屏以后落到画面外面的，收回到整条都看得见', () => {
    expect(within(1000, 220, 820)).toBe(576)
    expect(within(1000, 900, 820)).toBe(0)
  })
})
