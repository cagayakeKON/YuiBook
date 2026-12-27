import { beforeAll, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import { setVoice } from '../commands/books.ts'
import { findSentences } from '../find.ts'
import type { Book, Chapter, ChapterBlock } from '../library.ts'
import { faceOf, stripLengths } from './face.ts'
import { endOf, excerpt, findBooks, savedSentences, timelineOf, usesRecording } from './shelf.ts'

let shelf: TestShelf
beforeAll(async () => {
  shelf = await openShelf()
})

describe('找', () => {
  test('书名、篇名、作者都能找', () => {
    const { books } = shelf.get().library
    expect(findBooks(books, '漱石').map((b) => b.id)).toEqual(['yume', 'neko'])
    expect(findBooks(books, '第一夜').map((b) => b.id)).toEqual(['yume'])
    expect(findBooks(books, 'ALICE').map((b) => b.id)).toEqual(['alice'])
    expect(findBooks(books, ' ')).toHaveLength(books.length)
    expect(findBooks(books, '没有')).toEqual([])
  })
  test('原文和译文都能找，什么都没填就不找', () => {
    const { books } = shelf.get().library
    expect(findSentences(books, '瓜実顔')).toMatchObject([{ index: 2 }])
    expect(findSentences(books, shelf.sentence(0).translation.slice(0, 4)).length).toBeGreaterThan(0)
    expect(findSentences(books, '  ')).toEqual([])
  })
  test('这本书里收藏过东西的句子', () => {
    expect(savedSentences(shelf.get(), shelf.book())).toContain(2)
  })
})

describe('时间轴', () => {
  test('有录音就用录音，选了 AI 朗读就按长度估算', () => {
    expect(timelineOf(shelf.book())).toBe(shelf.book().recording)
    const undo = shelf.run(setVoice({ bookId: 'yume', voice: 'ai' }))
    expect(usesRecording(shelf.book())).toBe(false)
    expect(timelineOf(shelf.book())).toBe(shelf.book().estimate)
    undo()
  })
  test('每句的结束就是下一句的开始', () => {
    const t = { starts: [0, 2, 5], duration: 9 }
    expect([0, 1, 2].map((i) => endOf(t, i))).toEqual([2, 5, 9])
  })
})

/** 两章的书，第二章开头是章名 */
function manyChapters(): Book {
  const base = shelf.book()
  const [only] = base.chapters as [Chapter]
  const text = (from: number, to: number, style: 'body' | 'heading') => ({ key: `text-${from}`, type: 'text', style, sentences: shelf.all().slice(from, to) }) as ChapterBlock
  const chapters: Chapter[] = [
    { ...only, id: 'c001', index: 0, from: 0, count: 10, blocks: [text(0, 10, 'body')] },
    { ...only, id: 'c002', index: 1, from: 10, count: 28, blocks: [text(10, 11, 'heading'), text(11, 38, 'body')] },
  ]
  return { ...base, chapters, chapterAt: (i) => chapters[i < 10 ? 0 : 1] }
}

describe('摊开的书上的那一段', () => {
  const all = (position: number) => excerpt(shelf.book(), position).flatMap((p) => p.parts)
  test('没读过的从头开始，不标出哪一句', () => {
    expect(all(-1)[0]).toMatchObject({ index: 0, when: 'none' })
    expect(all(-1).every((p) => p.when === 'none')).toBe(true)
  })
  test('停在哪一句就标出哪一句，前面带一小截', () => {
    const parts = all(6)
    expect(parts.map((p) => p.when).slice(0, 3)).toEqual(['before', 'here', 'after'])
    expect(parts[1]?.index).toBe(6)
    expect(shelf.sentence(5).text.endsWith(parts[0]?.text ?? '-')).toBe(true)
  })
  test('从段落中间开始的，段首不空格', () => {
    const middle = shelf.all().findIndex((s) => s.index > 2 && !s.opens && !shelf.sentence(s.index - 1).opens)
    expect(excerpt(shelf.book(), middle)[0]?.flush).toBe(true)
  })
  test('停在一章的开头：不重复章名，也不带出上一章的字', () => {
    const book = manyChapters()
    const second = book.chapters[1] as Chapter
    const parts = excerpt(book, second.from).flatMap((p) => p.parts)
    expect(parts.some((p) => p.text.includes(book.sentences[second.from]?.text ?? '-'))).toBe(false)
    expect(parts[0]).toMatchObject({ index: second.from + 1, when: 'here' })
    // 停在正文的第一句，前面只有章名，也不带
    expect(excerpt(book, second.from + 1)[0]?.parts[0]).toMatchObject({ index: second.from + 1, when: 'here' })
  })
  test('停在最后一句也不出错', () => {
    expect(all(shelf.book().sentences.length - 1).at(-1)?.when).toBe('here')
  })
})

test('书的样子：自带的画、用户的图片、只有书名', () => {
  const book = shelf.book()
  expect(faceOf(book)).toMatchObject({ title: '夢十夜', section: '第一夜', cover: 'art', image: expect.stringMatching(/^data:image\/webp;base64,/) })
  expect(faceOf({ ...book, record: { ...book.record, cover: { kind: 'image', image: 'data:x' } } }).image).toBe('data:x')
})
test('句子条的长短跟着句子走', () => {
  const lengths = stripLengths(shelf.book())
  expect(lengths).toHaveLength(shelf.book().sentences.length)
  expect(lengths[0]).toBe('こんな夢を見た。'.length)
})
