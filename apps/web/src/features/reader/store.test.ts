import { expect, test } from 'vitest'
import { reader, useReader } from './store.ts'

test('连续朗读移到下一句不会再次授权自动解释，手动点同一句会', () => {
  reader.enter('c001-0001')
  reader.open('c001-0001')
  const first = useReader.getState().openTurn
  reader.open('c001-0002', null, 'playback')
  expect(useReader.getState().openTurn).toBe(first)
  reader.open('c001-0002', 1)
  expect(useReader.getState().openTurn).toBe(first + 1)
})
