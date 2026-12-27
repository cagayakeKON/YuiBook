import 'fake-indexeddb/auto'
import { favoriteId, tokenHashOf } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { shelve } from '../testing/book.ts'
import { addFavorite, type ExplainRow, editSentence, explainKey, explainTable, getData, loadChapters, mergeSentence, run, type Sentence, showExplains, wordDraft } from './index.ts'
import { tokenize } from './text.ts'

/** 分词把 は、らいたい 连成了 はらう；ゅか 不是词；辛い 读错了 */
const LINES = ['高校生 はらいたい/VERB//はらう こんな/DET 感じ', 'でし/AUX ゅか/NOUN', '辛い/ADJ/からい', '雨 が/ADP 降る/VERB']
let n = 0
let id = ''
beforeEach(async () => {
  id = `fix${++n}`
  await shelve(id, [LINES])
  await loadChapters(id, ['c001'])
})
const book = () => {
  const b = getData().library.book(id)
  if (!b) throw new Error('没有这本书')
  return b
}
const at = (index: number): Sentence => {
  const s = book().sentences[index]
  if (!s) throw new Error('没有这一句')
  return s
}
const word = (index: number, text: string) => {
  const s = at(index)
  const w = s.words.find((x) => s.text.slice(...x.at) === text)
  if (!w) throw new Error(`没有 ${text}`)
  return w
}
async function explain(index: number, fixes: ExplainRow['fixes']) {
  const s = at(index)
  const row: ExplainRow = {
    key: explainKey(id, 'zh-Hans', s),
    bookId: id,
    native: 'zh-Hans',
    sentenceId: s.id,
    text: s.text,
    tokenHash: s.tokenHash,
    translation: `第${index}句`,
    structure: '',
    words: s.words.map((w) => ({ at: w.at, meaning: '意思' })),
    phrases: [],
    grammar: [],
    ...(fixes && { fixes }),
    model: 'm',
    prompt: 3,
    flex: false,
    cost: 0,
    madeAt: 1,
  }
  await explainTable.put([row])
  showExplains()
}
const daitai = () => ({ at: word(0, 'はらいたい').at, lemma: 'だいたい', pos: 'ADV' as const })

describe('AI 指出原形错了的词', () => {
  test('这一句换成对的原形和词性，书里的字和位置不动；别的句子、没有指出的词照旧', async () => {
    const before = at(0)
    await explain(0, [daitai()])
    expect(word(0, 'はらいたい')).toEqual({ at: daitai().at, lemma: 'だいたい', pos: 'ADV', meaning: '意思', note: '' })
    expect(at(0).text).toBe(before.text)
    expect(at(0).words.map((w) => w.at)).toEqual(before.words.map((w) => w.at))
    expect(word(0, '感じ').lemma).toBe('感じ')
    expect(getData().library.words.has('ja:はらう')).toBe(false)
    expect(getData().library.words.has('ja:だいたい')).toBe(true)
  })
  test('不是一个词的，原形写书里的样子，没有词性', async () => {
    await explain(1, [{ at: word(1, 'ゅか').at, lemma: '', pos: 'X' }])
    expect(word(1, 'ゅか')).toMatchObject({ lemma: 'ゅか', pos: 'X' })
  })
  test('只是读音错了，词性、变形都留着；书上印了注音的不动', async () => {
    const { at: here } = word(2, '辛い')
    const cut = () => tokenize('辛い', book().lang, getData().library)
    const before = cut()
    expect(before[0]?.reading).toBe('からい')
    await explain(2, [{ at: here, lemma: '辛い', reading: 'つらい', pos: 'ADJ' }])
    expect(word(2, '辛い')).toMatchObject({ lemma: '辛い', reading: 'つらい', lemmaReading: 'つらい', pos: 'ADJ' })
    expect(cut()).toEqual(before)
  })
  test('收藏的是对的原形', async () => {
    await explain(0, [daitai()])
    const place = { book: book(), index: 0 }
    run(addFavorite(wordDraft(getData().library, place, word(0, 'はらいたい'))))
    expect(getData().records.favorites.get(favoriteId('word', 'ja', 'だいたい', ''))?.text).toBe('だいたい')
  })
  test('分词原来的结果还留着，重新解释时送去的是它', async () => {
    await explain(0, [daitai()])
    expect(at(0).cut?.find((w) => w.at[0] === daitai().at[0])?.lemma).toBe('はらう')
  })
  test('改了译文，不把 AI 指出的当成自己写的：重新解释时没有再指出，就回到原来的', async () => {
    const key = explainKey(id, 'zh-Hans', at(0))
    await explain(0, [daitai()])
    const s = at(0)
    expect(tokenHashOf(s.words)).not.toBe(s.tokenHash)
    expect(explainKey(id, 'zh-Hans', s)).toBe(key)
    run(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: ['我写的'], structure: '', words: s.words }))
    expect(word(0, 'はらいたい').lemma).toBe('だいたい')
    expect(explainKey(id, 'zh-Hans', at(0))).toBe(key)
    await explain(0, undefined)
    expect(at(0).translation).toBe('我写的')
    expect(word(0, 'はらいたい').lemma).toBe('はらう')
  })
  test('自己改过读音的词，以自己的为准', async () => {
    const s = at(2)
    run(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: [], structure: '', words: s.words.map((w) => (w.lemma === '辛い' ? { ...w, reading: 'カライ' } : w)) }))
    await explain(2, [{ at: word(2, '辛い').at, lemma: '辛い', reading: 'つらい', pos: 'ADJ' }])
    expect(word(2, '辛い').reading).toBe('カライ')
  })
  test('和下一句合并以后还在，位置也对', async () => {
    await explain(2, [{ at: word(2, '辛い').at, lemma: '辛い', reading: 'つらい', pos: 'ADJ' }])
    await explain(1, [{ at: word(1, 'ゅか').at, lemma: '', pos: 'X' }])
    run(mergeSentence({ bookId: id, sentenceId: at(1).id }))
    expect(at(1).tokenHash).toBe(tokenHashOf(at(1).cut ?? []))
    expect(word(1, 'ゅか')).toMatchObject({ lemma: 'ゅか', pos: 'X' })
    expect(word(1, '辛い')).toMatchObject({ lemmaReading: 'つらい' })
    const merged = at(1)
    run(editSentence({ bookId: id, sentenceId: merged.id, texts: [merged.text], translations: [merged.translation], structure: merged.structure, words: merged.words.map((w, i) => (i ? w : { ...w, reading: 'べつ' })) }))
    expect(at(1)).toMatchObject({ explained: 'no', translation: '' })
    expect(at(1).tokenHash).not.toBe(merged.tokenHash)
  })
})
