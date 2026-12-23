import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { chapterId, favoriteId, fingerprint, hash, sentenceId, wordId } from './ids.ts'

test('章和句子的编号位数固定，按字排就是按顺序排', () => {
  expect(chapterId(3)).toBe('c003')
  expect(sentenceId('c003', 12)).toBe('c003-0012')
})
test('同一个词写法一样、读音不同，是两条收藏', () => {
  expect(favoriteId('word', 'ja', '人気', 'にんき')).not.toBe(favoriteId('word', 'ja', '人気', 'ひとけ'))
})
test('多几个空格还是同一条', () => {
  expect(favoriteId('sentence', 'en', ' Down,  down. ')).toBe(favoriteId('sentence', 'en', 'Down, down.'))
})
test('没有读音时结尾不留冒号', () => {
  expect(favoriteId('grammar', 'ja', '〜たまま')).toBe('grammar:ja:〜たまま')
})
test('再长的句子，编号也不超过数据库的上限，不同的句子不会相同', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'grapheme', minLength: 60, maxLength: 400 }), (text) => {
      expect(favoriteId('sentence', 'ja', text).length).toBeLessThanOrEqual(200)
      expect(favoriteId('sentence', 'ja', `${text}一`)).not.toBe(favoriteId('sentence', 'ja', `${text}二`))
    }),
  )
  expect(wordId('ja', '女', 'おんな')).toBe('ja:女:おんな')
})
test('内容一样，算出的书的编号就一样', async () => {
  expect(await fingerprint('夢')).toBe(await fingerprint('夢'))
  expect(await fingerprint('夢')).not.toBe(await fingerprint('夢 '))
  expect(await fingerprint('夢')).toMatch(/^[0-9a-f]{20}$/)
})
test('哈希总是 32 位的正整数', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'grapheme' }), (s) => {
      const n = hash(s)
      expect(Number.isInteger(n) && n >= 0 && n < 2 ** 32).toBe(true)
    }),
  )
})
