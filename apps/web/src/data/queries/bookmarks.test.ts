import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import * as data from '../index.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf()
})
const at = (n: number) => ({ bookId: 'yume', sentenceId: shelf.sentence(n).id })
const marks = (book = 'yume') => data.bookmarksOf(shelf.get().records.bookmarks, shelf.book(book))
const mark = (...all: number[]) => {
  for (const place of all.map(at)) shelf.run(data.addBookmark(place))
}

describe('书签', () => {
  test('按在书里的先后排，不看是什么时候加的，也不混进别的书', () => {
    mark(9, 2)
    expect(marks().map((m) => m.index)).toEqual([2, 9])
    expect(marks()[0]?.text).toBe(shelf.sentence(2).text)
    expect(marks('oz')).toEqual([])
  })
  test('同一句加两次只有一个', () => {
    mark(4, 4)
    expect(marks()).toHaveLength(1)
  })
  test('书里没有的句子，加不上', () => {
    shelf.run(data.addBookmark({ bookId: 'yume', sentenceId: 'c001-9999' }))
    shelf.run(data.addBookmark({ bookId: 'none', sentenceId: 'c001-0001' }))
    expect(shelf.get().records.bookmarks.size).toBe(0)
  })
  test('两句合成一句，书签也成了一个，能一起去掉', () => {
    mark(3, 4)
    shelf.run(data.mergeSentence(at(3)))
    expect(marks()).toMatchObject([{ index: 3, text: shelf.sentence(3).text }])
    shelf.run(data.removeBookmarks({ ids: marks()[0]?.ids ?? [] }))
    expect(shelf.get().records.bookmarks.size).toBe(0)
  })
  test('那一句删掉了，书签挪到后面的一句', () => {
    mark(5)
    const next = shelf.sentence(6).text
    shelf.run(data.deleteSentence(at(5)))
    expect(marks()).toMatchObject([{ index: 5, text: next }])
  })
  test('删掉的是一章的最后一句，书签挪到前面的一句', () => {
    const last = shelf.book().sentences.length - 1
    mark(last)
    shelf.run(data.deleteSentence(at(last)))
    expect(marks()).toMatchObject([{ index: last - 1 }])
  })
  test('书从书架上移除再放回来，书签还在', () => {
    mark(5)
    shelf.run(data.removeBook({ bookId: 'yume' }))
    shelf.run(data.restoreSamples({}))
    expect(marks()).toHaveLength(1)
  })
})
