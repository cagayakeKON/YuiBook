import { beforeAll, expect, test } from 'vitest'
import { type Book, percentOf } from '../../data/index.ts'
import { openShelf } from '../../testing/shelf.ts'
import { percentShown } from './percent.ts'

let book: Book
beforeAll(async () => {
  book = (await openShelf({ favorites: false })).book()
})

test('书眉上的百分比和书架上的一样，都按句子算', () => {
  for (const at of [0, 9, 20, book.sentences.length - 1]) expect(percentShown(book, at, { onPlate: false, ended: false })).toBe(percentOf(book, at))
})
test('停在扉页是 0%', () => {
  expect(percentShown(book, 0, { onPlate: true, ended: false })).toBe(0)
})
test('看到最后一句就是 100%。眼前第一句还在它前面', () => {
  expect(percentShown(book, book.sentences.length - 6, { onPlate: false, ended: true })).toBe(100)
})
