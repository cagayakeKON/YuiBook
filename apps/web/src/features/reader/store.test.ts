import { expect, test } from 'vitest'
import { reader, useReader } from './store.ts'

test('仅定位跨章命中会关闭旧解释并标出目标，不触发自动解释，翻页后去掉标记', () => {
  reader.enter('c001-0001')
  reader.open('c001-0001')
  reader.goTo('c003-0001', true)
  expect(useReader.getState()).toMatchObject({ open: null, chapter: 'c003', at: 'c003-0001', highlight: 'c003-0001', openTurn: 1 })
  reader.leave()
  expect(useReader.getState().highlight).toBeNull()
  reader.goTo('c003-0002')
  expect(useReader.getState().highlight).toBeNull()
})

test('连续朗读移到下一句不会再次授权自动解释，手动点同一句会', () => {
  reader.enter('c001-0001')
  reader.open('c001-0001')
  const first = useReader.getState().openTurn
  reader.follow('c001-0002')
  expect(useReader.getState().openTurn).toBe(first)
  reader.open('c001-0002', { near: 1 })
  expect(useReader.getState().openTurn).toBe(first + 1)
})

test('会话归属与首屏确认隔离：切书、过期会话与未确认远跳不能污染进度确认状态', () => {
  reader.enter('c001-0500', 'book-a')
  const aSession = useReader.getState().session
  expect(useReader.getState()).toMatchObject({ bookId: 'book-a', at: 'c001-0500', confirmed: false })
  // 错误的 bookId 或过期 session 均不能确认
  reader.confirm('book-b', aSession)
  expect(useReader.getState().confirmed).toBe(false)
  reader.confirm('book-a', aSession - 1)
  expect(useReader.getState().confirmed).toBe(false)
  // 匹配当前 bookId 和 session 才确认
  reader.confirm('book-a', aSession)
  expect(useReader.getState().confirmed).toBe(true)
  // 远跳重置为未确认，只有目标渲染后才允许保存新位置
  reader.goTo('c001-1200')
  expect(useReader.getState()).toMatchObject({ at: 'c001-1200', confirmed: false })
  // 立即切换到书 B（恰好拥有相同句号），旧会话 A 的 confirm 不会影响 B
  reader.enter('c001-0001', 'book-b')
  const bSession = useReader.getState().session
  expect(bSession).toBeGreaterThan(aSession)
  expect(useReader.getState()).toMatchObject({ bookId: 'book-b', at: 'c001-0001', confirmed: false })
  reader.confirm('book-a', aSession)
  expect(useReader.getState().confirmed).toBe(false)
  // place 表示用户真正在当前页翻到的位置，立即可确认
  reader.place('c001-0005')
  expect(useReader.getState()).toMatchObject({ at: 'c001-0005', confirmed: true })
})
