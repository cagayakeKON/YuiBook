import { describe, expect, test } from 'vitest'
import { addNew, aiMayNote, noteOn, retagged } from './actions.ts'
import { favoriteId } from './ids.ts'
import { type FavoriteRecord, favoriteRecord } from './records.ts'

const by = { by: 'Claude', now: 100 }
const mine = (text: string, reading = '', change: Partial<FavoriteRecord> = {}) => favoriteRecord.parse({ id: favoriteId('word', 'ja', text, reading), updatedAt: 1, createdAt: 1, kind: 'word', lang: 'ja', text, reading, meaning: '我写的', pos: 'NOUN', source: { from: 'own' }, ...change })
const ai = (text: string, reading = '') => ({ lang: 'ja', text, reading, meaning: 'AI 写的' })

describe('AI 存进收藏', () => {
  test('没有的加上，写明是谁存的；编号和在书里收藏的一样', () => {
    const { added, had } = addNew([], [{ ...ai('蜻蛉', 'とんぼ'), example: { text: '蜻蛉が飛ぶ。', translation: '蜻蜓在飞。' } }], by)
    expect(had).toEqual([])
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ id: favoriteId('word', 'ja', '蜻蛉', 'とんぼ'), by: 'Claude', updatedAt: 100, createdAt: 100, sample: false, source: { from: 'own' }, sentence: { text: '蜻蛉が飛ぶ。' } })
  })
  test('已经收藏过的不动：读音一样，或者有一边没写读音', () => {
    const old = mine('蜻蛉', 'とんぼ')
    expect(addNew([old], [ai('蜻蛉', 'とんぼ')], by)).toEqual({ added: [], had: [old.id] })
    expect(addNew([old], [ai('蜻蛉')], by)).toEqual({ added: [], had: [old.id] })
    const bare = mine('気が利く')
    expect(addNew([bare], [ai('気が利く', 'きがきく')], by)).toEqual({ added: [], had: [bare.id] })
  })
  test('用户改过读音的，改之前和之后的都认得', () => {
    const old = mine('蜻蛉', 'とんぼ', { own: { reading: 'かげろう' } })
    expect(addNew([old], [ai('蜻蛉', 'かげろう'), ai('蜻蛉', 'とんぼ')], by)).toEqual({ added: [], had: [old.id] })
  })
  test('写法一样、读音不同的是两个词；别的语言、句子不算', () => {
    const list = [mine('辛い', 'からい'), mine('die', '', { lang: 'de', id: 'word:de:die' }), mine('走る', '', { kind: 'sentence', id: 'sentence:ja:走る' })]
    expect(addNew(list, [ai('辛い', 'つらい'), { lang: 'en', text: 'die', meaning: '死' }, ai('走る', 'はしる')], by).added.map((f) => f.text)).toEqual(['辛い', 'die', '走る'])
  })
  test('一次给了两个一样的，只存一个；再存一次，一个都不加', () => {
    const { added, had } = addNew([], [ai('蜻蛉', 'とんぼ'), ai(' 蜻蛉 ', 'とんぼ')], by)
    expect([added.length, had.length]).toEqual([1, 0])
    expect(addNew(added, [ai('蜻蛉', 'とんぼ')], { by: 'Gemini', now: 200 })).toEqual({ added: [], had: [added[0]?.id] })
  })
  test('没有意思、没有写法的不收', () => {
    expect(() => addNew([], [{ ...ai('蜻蛉'), meaning: ' ' }], by)).toThrow()
    expect(() => addNew([], [ai('  ')], by)).toThrow()
  })
  test('句子和语法也能存，和同样文字的单词不是一条', () => {
    const { added } = addNew(
      [mine('走る')],
      [
        { ...ai('走る'), kind: 'sentence' },
        { ...ai('〜ている'), kind: 'grammar', tags: ['t1'] },
      ],
      by,
    )
    expect(added.map((f) => [f.kind, f.id, f.tags])).toEqual([
      ['sentence', favoriteId('sentence', 'ja', '走る'), []],
      ['grammar', favoriteId('grammar', 'ja', '〜ている'), ['t1']],
    ])
  })
})

describe('笔记和标签', () => {
  test('写了新的就记下时间；空的是去掉；没有改字不算写过', () => {
    const f = mine('蜻蛉', 'とんぼ')
    expect(noteOn(f, undefined, '秋天', 9)).toMatchObject({ favorite: { notedAt: 9, updatedAt: 9 }, note: { id: f.id, text: '秋天', updatedAt: 9 } })
    expect(noteOn(f, undefined, '  ', 9)).toMatchObject({ note: null })
    expect(noteOn(f, { id: f.id, v: 1, updatedAt: 1, text: '秋天' }, '秋天', 9).favorite.notedAt).toBeUndefined()
  })
  test('AI 写的记着是谁写的，用户改过以后就是用户的；别的设备上的那份留着', () => {
    const f = mine('蜻蛉')
    const { note } = noteOn(f, undefined, '一种昆虫', 9, 'Claude')
    expect(note?.by).toBe('Claude')
    expect(aiMayNote(note ?? undefined)).toBe(true)
    const changed = noteOn(f, { ...(note as NonNullable<typeof note>), others: ['另一份'] }, '蜻蜓', 10).note
    expect(changed).toEqual({ id: f.id, v: 1, updatedAt: 10, text: '蜻蜓', others: ['另一份'] })
    expect(aiMayNote(changed ?? undefined)).toBe(false)
    expect(aiMayNote(undefined)).toBe(true)
  })
  test('标签加上、去掉，不重复', () => {
    expect(retagged(mine('蜻蛉', '', { tags: ['a', 'b'] }), { add: ['b', 'c'], remove: ['a'] }, 5)).toMatchObject({ tags: ['b', 'c'], updatedAt: 5 })
  })
})
