import { sentenceId, timingPack } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../testing/shelf.ts'
import { mergeSentence, openBook, playableFrom, removeBook, setAudio, setTiming, setVoice, timingOf, updateBook } from './index.ts'
import { wordText } from './library.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf({ favorites: false })
})

describe('自带的六本书', () => {
  test('每个词的位置都对，原形、意思都有', () => {
    for (const book of shelf.get().library.books) {
      for (const s of shelf.all(book.id)) {
        let end = 0
        for (const w of s.words) {
          expect(w.at[0], `${book.id} ${s.id}`).toBeGreaterThanOrEqual(end)
          expect(wordText(s, w)).not.toMatch(/^\s|\s$/)
          expect(w.lemma).not.toBe('')
          end = w.at[1]
        }
        expect(end).toBeLessThanOrEqual(s.text.length)
        expect(s.translation, `${book.id} ${s.id}`).not.toBe('')
      }
    }
  })
  test('录音每句的开始都在前一句后面，不超过总长', () => {
    const r = shelf.book().recording
    expect(r?.starts).toHaveLength(38)
    r?.starts.forEach((t, i) => {
      expect(t).toBeGreaterThanOrEqual(r.starts[i - 1] ?? 0)
      expect(t).toBeLessThan(r.duration)
    })
  })
})

describe('没有变的不重算', () => {
  test('改一本书，别的书还是同一个，画面不用重画', () => {
    const before = shelf.get().library.books
    shelf.run(updateBook({ bookId: 'yume', title: '改过', author: '' }))
    const after = shelf.get().library.books
    expect(after[0]).not.toBe(before[0])
    expect(after.slice(1).every((b, i) => b === before[i + 1])).toBe(true)
  })
  test('只记进度时，整个书架都不变', () => {
    const { library } = shelf.get()
    shelf.run(openBook({ bookId: 'yume' }))
    expect(shelf.get().library).toBe(library)
  })
})

describe('找词条', () => {
  test('大小写不同也找得到', () => {
    expect(shelf.get().library.find('en', 'ALICE')?.lemma).toBe(shelf.get().library.find(null, 'Alice')?.lemma)
  })
  test('语言不对就找不到', () => {
    expect(shelf.get().library.find('en', '女')).toBeUndefined()
  })
  test('移除的书里的词不再出现', () => {
    shelf.run(removeBook({ bookId: 'yume' }))
    expect(shelf.get().library.find('ja', '瓜実顔')).toBeUndefined()
    expect(shelf.get().library.book('yume')).toBeUndefined()
  })
})

test('配了录音但还没有时间，就当没有录音，不出错', () => {
  shelf.run(setAudio({ bookId: 'rasho', audio: { id: 'user-x', name: 'x.mp3', file: 'audio/user-x', duration: 60 } }))
  expect(shelf.book('rasho').recording).toBeNull()
})
test('合并了跨段的两句，后面那段的开头还是段首', () => {
  const i = shelf.all().findIndex((s, n) => n > 0 && s.opens)
  const next = shelf.all().find((s) => s.index > i && s.opens)?.id
  shelf.run(mergeSentence({ bookId: 'yume', sentenceId: shelf.sentence(i - 1).id }))
  expect(shelf.all().find((s) => s.id === next)?.opens).toBe(true)
})

describe('录音里有的句子没有时间', () => {
  /** 示例的羅生門只有六句 */
  const attach = async (starts: Record<string, number>, ends: Record<string, number> = {}) => {
    const content = shelf.get().content.get('rasho')
    if (!content) throw new Error('没有正文')
    shelf.store.setContent([['rasho', { ...content, timing: { 'user-x': [timingPack.parse({ version: 1, chapter: 'c001', duration: 1000, starts, ends })] } }]])
    shelf.run(setAudio({ bookId: 'rasho', audio: { id: 'user-x', name: 'x.mp3', file: 'audio/user-x', duration: 1000, timing: 'lyrics' } }))
    const r = shelf.book('rasho').recording
    if (!r) throw new Error('没有录音')
    return r
  }
  const id = (n: number) => sentenceId('c001', n)
  test('估计在前后两句的中间，另外记下是估计的', async () => {
    const r = await attach({ [id(1)]: 10, [id(4)]: 40, [id(5)]: 200 }, { [id(4)]: 60 })
    expect(r.timed.slice(0, 6)).toEqual([true, false, false, true, true, false])
    expect(r.starts[0]).toBe(10)
    expect(r.starts).toEqual([...r.starts].sort((a, b) => a - b))
    expect(r.starts[2]).toBeLessThan(40)
    // 有时间的读到下一句有时间的为止，不会读到一半被切掉；知道结尾的读到结尾
    expect([r.stops[0], r.stops[3], r.stops[4]]).toEqual([40, 60, 1000])
    // 估计的读到下一句开始
    expect(r.stops[1]).toBe(r.starts[2])
    expect(r.stops[2]).toBe(40)
  })
  test('连续播放从哪一句开始', async () => {
    await attach({ [id(2)]: 10, [id(4)]: 40, [id(6)]: 200 }, { [id(4)]: 60 })
    const book = shelf.book('rasho')
    // 前面没有就往后；前面有就往前；中间隔着一大段别的声音，也往后
    expect([0, 1, 2, 4, 5].map((i) => playableFrom(book, i))).toEqual([1, 1, 1, 5, 5])
    // 后面都没有时间，也从前面最近的一句开始
    await attach({ [id(2)]: 10, [id(4)]: 40 })
    expect(playableFrom(shelf.book('rasho'), 5)).toBe(3)
    shelf.run(setVoice({ bookId: 'rasho', voice: 'ai' }))
    expect(playableFrom(shelf.book('rasho'), 0)).toBe(0)
  })
  test('一句都没有时间的章，知道录音里没有', async () => {
    const r = await attach({})
    expect(r.heard).toEqual([false])
    expect(playableFrom(shelf.book('rasho'), 3)).toBe(3)
  })
  test('用户调过的，就算有时间', async () => {
    await attach({ [id(1)]: 10, [id(4)]: 40 }, { [id(1)]: 12 })
    shelf.run(setTiming({ bookId: 'rasho', sentenceId: id(2), start: 20 }))
    const r = shelf.book('rasho').recording
    expect(r?.timed.slice(0, 4)).toEqual([true, true, false, true])
    expect(r?.starts[1]).toBe(20)
    expect(r?.stops[1]).toBe(40)
    // 挪到结尾后面，原来的结尾就不算了
    shelf.run(setTiming({ bookId: 'rasho', sentenceId: id(1), start: 15 }))
    expect(shelf.book('rasho').recording?.stops[0]).toBe(20)
  })
  test('合并的两句，读到后一句的结尾', async () => {
    await attach({ [id(1)]: 10, [id(2)]: 20, [id(3)]: 50 }, { [id(1)]: 18, [id(2)]: 30 })
    shelf.run(mergeSentence({ bookId: 'rasho', sentenceId: id(1) }))
    const r = shelf.book('rasho').recording
    expect([r?.starts[0], r?.stops[0], r?.starts[1]]).toEqual([10, 30, 50])
  })
})
test('以前配的录音没有记时间是怎么来的，自己配的都算估计的', () => {
  const old = { name: 'x.mp3', file: 'audio/x', duration: 1 }
  expect(timingOf({ ...old, id: 'user-1' })).toBe('estimate')
  expect(timingOf({ ...old, id: 'sample' })).toBe('align')
  expect(timingOf({ ...old, id: 'user-1', timing: 'lyrics' })).toBe('lyrics')
})
