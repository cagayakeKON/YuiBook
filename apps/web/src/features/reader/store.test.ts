import { expect, test } from 'vitest'
import { anchorWord, reader, useReader } from './store.ts'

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

test('轻点句末词打开详解时不自动选中该词，但保留锚点词供正文定位与调整分界使用', () => {
  reader.enter('c001-0014')
  reader.open('c001-0014', { near: 19 })
  expect(useReader.getState().open).toEqual({ id: 'c001-0014', word: null })
  expect(useReader.getState().anchor).toEqual({ id: 'c001-0014', word: 19 })
  expect(anchorWord(useReader.getState())).toBe(19)

  // 主动选中词表中的词时优先按该词定位
  reader.pick(3)
  expect(anchorWord(useReader.getState())).toBe(3)
  reader.pick(null)
  expect(anchorWord(useReader.getState())).toBe(19)

  // 用户手动滚走或关闭后清空锚点
  reader.leave()
  expect(anchorWord(useReader.getState())).toBeNull()
  reader.close()
  expect(anchorWord(useReader.getState())).toBeNull()
})
