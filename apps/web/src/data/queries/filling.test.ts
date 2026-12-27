import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, test } from 'vitest'
import { shelve } from '../../testing/book.ts'
import { addFavorite, contentStore, type ExplainRow, elsewhere, explainKey, explainTable, favoriteView, getData, loadChapters, phraseDraft, run, saveFavorite, sentenceDraft, showExplains, wordDraft } from '../index.ts'

const C = 'c001'
const LINES = ['電話//でんわ を/ADP かける/VERB 。/PUNCT', '眼鏡//めがね を/ADP かけ/VERB//かける た/AUX 。/PUNCT', '彼女/PRON は/ADP 気 が/ADP 利く/VERB 。/PUNCT', '雨 が/ADP 降る/VERB 。/PUNCT']
beforeAll(async () => {
  for (const id of ['b1', 'b2']) {
    await shelve(id, [LINES])
    await loadChapters(id, [C])
  }
  expect(await contentStore.read('books/b1/outline.json')).toBeTruthy()
})
const placeOf = (index: number, bookId = 'b1') => {
  const book = getData().library.book(bookId)
  const s = book?.sentences[index]
  if (!book || !s) throw new Error('没有这一句')
  return { book, index, s }
}
const wordIn = (index: number, lemma: string, bookId?: string) => {
  const { s, ...place } = placeOf(index, bookId)
  const word = s.words.find((w) => w.lemma === lemma)
  if (!word) throw new Error(`没有 ${lemma}`)
  return { place, word }
}
/** 收到一句的解释。没有写的词，意思是“某某的意思” */
async function explain(index: number, meanings: Record<string, string> = {}, more: Partial<ExplainRow> = {}, bookId = 'b1') {
  const { s } = placeOf(index, bookId)
  const row: ExplainRow = {
    key: explainKey(bookId, 'zh-Hans', s),
    bookId,
    native: 'zh-Hans',
    sentenceId: s.id,
    text: s.text,
    tokenHash: s.tokenHash,
    translation: `第${index}句的译文`,
    structure: '怎么拼起来的',
    words: s.words.map((w) => ({ at: w.at, meaning: meanings[w.lemma] ?? `${w.lemma}的意思` })),
    phrases: [],
    grammar: [],
    model: 'm',
    prompt: 1,
    flex: false,
    cost: 0.01,
    madeAt: 1,
    ...more,
  }
  await explainTable.put([row])
  showExplains()
}
const saved = (id: string) => {
  const f = getData().records.favorites.get(id)
  if (!f) throw new Error('没有收藏')
  return f
}
const viewOf = (id: string) => favoriteView(getData(), saved(id))

describe('收藏时还没有解释的', () => {
  test('解释到了自动补上：单词是那一句里的意思，不拿别处的', async () => {
    const { place, word } = wordIn(1, 'かける')
    const favorite = wordDraft(getData().library, place, word)
    run(addFavorite(favorite))
    await explain(0, { かける: '打（电话）' })
    // 别的句子解释了，和它没有关系
    expect(viewOf(favorite.id).meaning).toBe('')
    await explain(1, { かける: '戴' })
    expect(saved(favorite.id)).toMatchObject({ meaning: '戴', sentence: { translation: '第1句的译文' } })
    // 以后重新解释，收藏的不跟着变
    await explain(1, { かける: '戴上' })
    expect(viewOf(favorite.id).meaning).toBe('戴')
  })
  test('整句和词组也一样', async () => {
    const { s, ...place } = placeOf(2)
    const [ki, kiku] = [s.words.find((w) => w.lemma === '気'), s.words.find((w) => w.lemma === '利く')]
    if (!ki || !kiku) throw new Error('没有这两个词')
    const at = [ki.at[0], kiku.at[1]] as [number, number]
    const [sentence, phrase] = [sentenceDraft(place), phraseDraft(place, { at, meaning: '' })]
    run(addFavorite(sentence))
    run(addFavorite(phrase))
    await explain(2, {}, { phrases: [{ at, meaning: '机灵、周到' }] })
    expect(saved(sentence.id)).toMatchObject({ meaning: '第2句的译文', detail: '怎么拼起来的' })
    expect(saved(phrase.id)).toMatchObject({ text: '気が利く', type: 'phrase', meaning: '机灵、周到' })
  })
  test('自己写的意思不盖掉；没有接上 AI 时，能看到别处的意思', async () => {
    const { place, word } = wordIn(3, '雨')
    const favorite = { ...wordDraft(getData().library, place, word), own: { meaning: '我写的' } }
    run(saveFavorite({ favorite, note: '' }))
    expect(elsewhere(getData().library, 'ja', word)).toBe('')
    await explain(3, { 雨: '雨水' })
    expect(viewOf(favorite.id).meaning).toBe('我写的')
    // 另一本书里同一个词，还没有解释：给参考，但不当成那一句的
    const other = wordIn(3, '雨', 'b2')
    expect(other.word.meaning).toBe('')
    expect(elsewhere(getData().library, 'ja', other.word)).toBe('雨水')
  })
  test('都补上以后，不再改收藏', async () => {
    const before = getData().records.favorites
    await explain(1, { かける: '又一种' })
    expect(getData().records.favorites).toBe(before)
  })
})
