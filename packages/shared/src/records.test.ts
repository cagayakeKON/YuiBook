import { expect, test } from 'vitest'
import { isFunctionWord, wordClass } from './content.ts'
import { bookRecord, favoriteRecord, readRecord, recordSchemas } from './records.ts'
import { lookupResult } from './result.ts'

const book = { id: 'b1', updatedAt: 1, title: '夢十夜', lang: 'ja', explainLang: 'zh-Hans', chapters: ['c001'], look: { seed: ['#5a55a8', 36, 73], shape: 'sunny' }, cover: { kind: 'title' }, addedAt: 1 }

test('没写的字段补上默认的', () => {
  expect(bookRecord.parse(book)).toMatchObject({ v: 1, author: '', audio: null, voice: 'recording', sample: false, removedAt: null })
})
test('看不懂的字段原样留着，以后的新版写的不会丢', () => {
  expect(bookRecord.parse({ ...book, future: { x: 1 } })).toMatchObject({ future: { x: 1 } })
})
test('读别处来的记录：里面几层缺的也补上，看不懂的也留着；写着的不改；读不懂的是 null', () => {
  const old = { ...book, look: { ...book.look, light: 3 }, own: 1 }
  const read = readRecord('books', old)
  expect(read).toEqual({ ...bookRecord.parse(book), look: { ...book.look, focus: null, title: 'top', light: 3 }, own: 1 })
  expect(readRecord('books', read)).toEqual(read)
  expect(readRecord('books', { ...book, v: 2 })).toBeNull()
  expect(readRecord('books', null)).toBeNull()
})
test('更新的格式版本不当成旧的来读', () => {
  for (const schema of Object.values(recordSchemas)) expect(schema.safeParse({ ...book, v: 2 }).success).toBe(false)
})
test('收藏一定要说清出处', () => {
  const f = { id: 'x', updatedAt: 1, createdAt: 1, kind: 'word', lang: 'ja', text: '女' }
  expect(favoriteRecord.safeParse(f).success).toBe(false)
  expect(favoriteRecord.safeParse({ ...f, source: { from: 'book' } }).success).toBe(false)
  expect(favoriteRecord.safeParse({ ...f, source: { from: 'own' } }).success).toBe(true)
})
test('查询结果只要有内容和意思就能显示，其余都可以没有', () => {
  expect(lookupResult.parse({ kind: 'word', lang: 'ja', query: '女', meaning: '女人' })).toMatchObject({ parts: [], senses: [], followUps: [], pos: 'X' })
  expect(lookupResult.safeParse({ kind: 'word', lang: 'ja', query: '女' }).success).toBe(false)
})
test.each([
  ['NOUN', undefined, 'noun'],
  ['PRON', undefined, 'noun'],
  ['PRON', 'relative', 'other'],
  ['VERB', undefined, 'verb'],
  ['ADJ', undefined, 'adjective'],
  ['CCONJ', undefined, 'adverb'],
  ['ADP', undefined, 'other'],
] as const)('%s（%s）着色时算 %s', (pos, type, kind) => {
  expect(wordClass({ pos, type })).toBe(kind)
})
test('助词和标点不算实词', () => {
  expect(isFunctionWord({ pos: 'ADP' })).toBe(true)
  expect(isFunctionWord({ pos: 'NOUN' })).toBe(false)
})
