import { expect, test } from 'vitest'
import { movedIn } from './recut.ts'
import { reader, useReader } from './store.ts'

const ID = 'c001-0001'
const sentence = (text: string, cut: string[]) => {
  let at = 0
  const words = cut.map((w) => {
    const from = text.indexOf(w, at)
    at = from + w.length
    return { at: [from, at] as [number, number] }
  })
  return { id: ID, text, words }
}
const TEXT = 'もうくちきかない'
const old = [sentence(TEXT, ['もう', 'くちき', 'か', 'ない'])]
const now = [sentence(TEXT, ['もう', 'くち', 'きかない'])]
const box = { left: 0, top: 0, right: 1, bottom: 1 }

test('重新切过以后，点中的词按它开头的那个字找', () => {
  const moved = movedIn(old, now)
  expect([0, 1, 2, 3].map((n) => moved(ID, n))).toEqual([0, 1, 2, 2])
  expect(moved('c001-0099', 3)).toBe(3)
  expect(movedIn(old, [sentence('もうくちき', ['もう', 'くちき'])])(ID, 3)).toBe(3)
})
test('解释里选中的词、正文要守住的词跟着换', () => {
  reader.enter(ID)
  reader.open(ID, { word: 3 })
  reader.recut(old, now)
  expect(useReader.getState().open).toEqual({ id: ID, word: 2 })
  expect(useReader.getState().anchor).toEqual({ id: ID, word: 2 })
})
test('轻点的词换成新的字；选中的一段字不变，只换成碰到的词', () => {
  reader.enter(ID)
  reader.select({ tapped: true, id: ID, text: 'くちき', words: [{ sentence: 0, n: 1 }], rects: [box as never] })
  reader.recut(old, now)
  expect(useReader.getState().selection).toMatchObject({ tapped: true, text: 'くち', words: [{ sentence: 0, n: 1 }] })
  reader.select({ id: ID, text: 'くちきか', words: [1, 2].map((n) => ({ sentence: 0, n })), rects: [box as never] })
  reader.recut(old, now)
  expect(useReader.getState().selection).toMatchObject({
    text: 'くちきか',
    words: [
      { sentence: 0, n: 1 },
      { sentence: 0, n: 2 },
    ],
  })
})
test('没有重新切过的，状态一动不动', () => {
  reader.enter(ID)
  reader.open(ID, { word: 1 })
  const before = useReader.getState()
  reader.recut(old, [...old])
  expect(useReader.getState()).toBe(before)
})
test('前面的句子合并了，没有重切过的选中词还是它自己；重切过的按编号找到新的一行', () => {
  const other = { id: 'c001-0002', text: '雨が降る', words: [{ at: [0, 1] as [number, number] }, { at: [1, 2] as [number, number] }] }
  const next = { id: 'c001-0003', text: '雪だった', words: [{ at: [0, 1] as [number, number] }, { at: [1, 4] as [number, number] }] }
  const first = { id: 'c001-0000', text: '朝', words: [{ at: [0, 1] as [number, number] }] }
  reader.enter(other.id)
  reader.select({ tapped: true, id: other.id, text: '雨', words: [{ sentence: 1, n: 0 }], rects: [box as never] })
  reader.recut([first, other, next], [other, next])
  expect(useReader.getState().selection).toMatchObject({ text: '雨', words: [{ sentence: 0, n: 0 }] })
  reader.select({ tapped: true, id: ID, text: 'くちき', words: [{ sentence: 1, n: 1 }], rects: [box as never] })
  reader.recut([first, ...old, next], [...now, next])
  expect(useReader.getState().selection).toMatchObject({ text: 'くち', words: [{ sentence: 0, n: 1 }] })
})
test('这一句没有了，不再选中；读进别的章时不动', () => {
  const other = { id: 'c001-0002', text: '雨', words: [{ at: [0, 1] as [number, number] }] }
  reader.enter(ID)
  reader.select({ tapped: true, id: ID, text: 'くちき', words: [{ sentence: 0, n: 1 }], rects: [box as never] })
  const before = useReader.getState()
  reader.recut([undefined, other], [other, other])
  reader.recut([...old, other], [undefined, other])
  expect(useReader.getState()).toBe(before)
  reader.recut([...old, other], [other])
  expect(useReader.getState().selection).toBeNull()
})
