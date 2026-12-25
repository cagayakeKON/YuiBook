import { describe, expect, test } from 'vitest'
import { anchors, within } from './place.ts'

/** 标题栏的下边 */
const HEAD = 132
const rows = [-300, -20, 90, 200, 310, 420, 900].map((top, i) => ({ id: `r${i}`, top }))
const ids = (prefer: string | null) => anchors(rows, 820, prefer, HEAD).map((r) => r.id)

describe('重新排版时放回谁', () => {
  test('正在看的那一条还在眼前，就是它，旁边的排在后面', () => {
    expect(ids('r4')).toEqual(['r4', 'r3', 'r5', 'r2', 'r1'])
  })
  test('没有在看的，或者已经滚走了，用标题栏下面的第一条', () => {
    expect(ids(null)[0]).toBe('r3')
    expect(ids('r0')[0]).toBe('r3')
    expect(ids('r6')[0]).toBe('r3')
    expect(ids('没有这一条')[0]).toBe('r3')
  })
  test('只剩标题栏后面的几条、一条都没有，也不出错', () => {
    expect(anchors([{ id: 'a', top: 40 }], 820, null, HEAD)).toEqual([{ id: 'a', top: 40 }])
    expect(anchors([], 820, 'a', HEAD)).toEqual([])
  })
})
test('标题栏矮的时候，紧挨着它的那一条就算第一条', () => {
  expect(anchors(rows, 820, null, 68)[0]?.id).toBe('r2')
  expect(within(1000, 900, 820, 68)).toBe(68)
})
describe('放回什么高度', () => {
  test('还看得见就一点都不动，贴着下边、伸到上边的也一样', () => {
    for (const top of [-30, 0, 400, 770]) expect(within(top, 220, 820, HEAD)).toBe(top)
  })
  test('转成横屏以后落到画面外面的，收回到整条都看得见', () => {
    expect(within(1000, 220, 820, HEAD)).toBe(576)
    expect(within(1000, 900, 820, HEAD)).toBe(132)
  })
})
