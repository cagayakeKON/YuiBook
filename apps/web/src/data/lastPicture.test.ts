import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepLastPicture, lastPictureOf } from './lastPicture.ts'

const art = { chapter: 'c001', block: 'image-0' }
const local = new Map<string, string>()
let writes = 0
beforeEach(() => {
  local.clear()
  writes = 0
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => local.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes++
      local.set(key, value)
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

test('停在哪张图，下次还是那张图，每本书各记各的', () => {
  keepLastPicture('a', 'c002-0001', art)
  keepLastPicture('b', null, { chapter: 'c003', block: 'image-4' })
  expect(lastPictureOf('a', 'c002-0001')).toEqual(art)
  expect(lastPictureOf('b', null)).toEqual({ chapter: 'c003', block: 'image-4' })
  expect(lastPictureOf('c', null)).toBeNull()
})
test('后来又读到了别处，或者从头读了，就不再回到那张图', () => {
  keepLastPicture('a', 'c002-0001', art)
  expect(lastPictureOf('a', 'c005-0009')).toBeNull()
  expect(lastPictureOf('a', null)).toBeNull()
})
test('翻到有字的一页就去掉；没有变的不重复写', () => {
  keepLastPicture('a', null, null)
  expect(writes).toBe(0)
  keepLastPicture('a', null, art)
  keepLastPicture('a', null, { ...art })
  expect(writes).toBe(1)
  keepLastPicture('a', null, null)
  expect(lastPictureOf('a', null)).toBeNull()
  expect(writes).toBe(2)
})
test('只留最近的几本；存的东西坏了、存不下，都当作没有', () => {
  for (let i = 0; i < 50; i++) keepLastPicture(`book-${i}`, null, art)
  expect(lastPictureOf('book-0', null)).toBeNull()
  expect(lastPictureOf('book-49', null)).toEqual(art)
  const [key = ''] = local.keys()
  for (const bad of ['{', '{}', '[1,["a"]]', '[["a",{"chapter":3}]]']) {
    local.set(key, bad)
    expect(lastPictureOf('a', null)).toBeNull()
  }
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw new Error('full')
    },
  })
  expect(() => keepLastPicture('a', null, art)).not.toThrow()
})
