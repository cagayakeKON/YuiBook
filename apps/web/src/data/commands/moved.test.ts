import { bookmarkId, sentenceId, type TextPack, textPack, tokenHashOf } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import { addBookmark, addFavorite, mergeSentence, sentenceDraft, setProgress, setTiming } from '../index.ts'
import { movedId, moveSentences, movesBetween } from './moved.ts'

const pack = (...texts: string[]): TextPack => textPack.parse({ version: 1, chapter: 'c001', sentences: texts.map((text, i) => ({ id: sentenceId('c001', i + 1), paragraph: 0, text, words: [], tokenHash: tokenHashOf([]) })) })
const id = (n: number) => sentenceId('c001', n)

describe('同一章，两台设备分句不一样', () => {
  test('那边多分了一句，后面的都往后挪；没有变的不写', () => {
    expect([...movesBetween(pack('一。二。', '三。', '四。'), pack('一。', '二。', '三。', '四。'))]).toEqual([
      [id(2), id(3)],
      [id(3), id(4)],
    ])
  })
  test('那边少分了一句，合在一起的都算那一句；空白不一样多也对得上', () => {
    expect([...movesBetween(pack('一。', '二 。', '三。'), pack('一。二。', '三。'))]).toEqual([
      [id(2), id(1)],
      [id(3), id(2)],
    ])
    expect(movesBetween(pack('一。', '二。'), pack('一。', '二。')).size).toBe(0)
  })
  test('拆开过的句子，小号留着', () => {
    expect(movedId(new Map([[id(2), id(3)]]), `${id(2)}.2`)).toBe(`${id(3)}.2`)
    expect(movedId(new Map(), 'x')).toBe('x')
  })
})

describe('记着的位置跟着挪', () => {
  let shelf: TestShelf
  const at = (n: number) => ({ bookId: 'yume', sentenceId: shelf.sentence(n).id })
  /** 正文里在第 2 句前面多出一句 */
  const shifted = (ids = shelf.book().ids) => {
    const theirs = textPack.parse({ version: 1, chapter: ids[0]?.split('-')[0], sentences: ids.map((s, i) => ({ id: s, paragraph: 0, text: i < 1 ? shelf.sentence(0).text : i === 1 ? '多出来的' : (shelf.sentence(i - 1).text ?? ''), words: [], tokenHash: tokenHashOf([]) })) })
    const moves = Object.fromEntries(ids.slice(1, -1).map((s, i) => [s, ids[i + 2] as string]))
    return moveSentences({ bookId: 'yume', moves, theirs })
  }
  beforeEach(async () => {
    shelf = await openShelf()
  })
  test('进度、书签、收藏、修改、时间都到对应的那一句，别的书不动', () => {
    const ids = shelf.book().ids
    const call = shifted()
    const [three, four] = [at(3), at(4)]
    shelf.run(setProgress(at(5)))
    shelf.run(setProgress({ bookId: 'oz', sentenceId: shelf.book('oz').ids.at(-1) as string }))
    shelf.run(addBookmark(four))
    shelf.run(addBookmark(at(5)))
    const draft = sentenceDraft({ book: shelf.book(), index: 6 })
    shelf.run(addFavorite(draft))
    shelf.run(mergeSentence(at(8)))
    shelf.run(setTiming({ ...three, start: 7 }))
    shelf.run(call)
    const { records } = shelf.get()
    expect(records.progress.get('yume')?.sentenceId).toBe(ids[6])
    expect(records.progress.get('oz')?.sentenceId).toBe(shelf.book('oz').ids.at(-1))
    expect([...records.bookmarks.keys()].sort()).toEqual([bookmarkId('yume', ids[5] as string), bookmarkId('yume', ids[6] as string)])
    expect(records.favorites.get(draft.id)?.source).toMatchObject({ sentenceId: ids[7] })
    expect([...records.edits.values()]).toMatchObject([{ sentenceId: ids[9], covers: [ids[9], ids[10]] }])
    expect([...records.timing_edits.values()]).toMatchObject([{ sentenceId: ids[4], start: 7 }])
  })
  test('文字已经对得上的（另一台设备按新的编号记的），不再挪', () => {
    shelf.run(addBookmark(at(4)))
    const [mark] = shelf.get().records.bookmarks.values()
    const call = shifted()
    const { theirs } = call.input as { theirs: TextPack }
    shelf.store.write([{ collection: 'bookmarks', id: mark?.id ?? '', record: mark ? { ...mark, text: theirs.sentences.find((s) => s.id === mark.sentenceId)?.text ?? '' } : null }])
    shelf.run(call)
    expect(shelf.get().records.bookmarks.has(mark?.id ?? '')).toBe(true)
  })
})
