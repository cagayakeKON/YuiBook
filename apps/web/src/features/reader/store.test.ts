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
  reader.open('c001-0002', null, 'playback')
  expect(useReader.getState().openTurn).toBe(first)
  reader.open('c001-0002', 1)
  expect(useReader.getState().openTurn).toBe(first + 1)
})
