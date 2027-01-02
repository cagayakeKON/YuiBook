import 'fake-indexeddb/auto'
import { language } from '@yuibook/languages'
import { favoriteId, tokenHashOf } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { shelve } from '../testing/book.ts'
import { addFavorite, type ExplainRow, editSentence, explainKey, explainTable, favoritePlace, getData, loadChapters, mergeSentence, run, type Sentence, setSettings, showExplains, updateBook, wordDraft, wordText } from './index.ts'
import { tokenize } from './text.ts'

/** 分词把 くち、きかない 切成了 くちき、か、ない */
const LINES = ['もう/ADV くちき/ADJ//くちい か/PART ない/ADJ', '雨 が/ADP 降る/VERB', 'くち が/ADP ない/ADJ']
const RECUT: NonNullable<ExplainRow['recuts']> = [
  {
    at: [2, 8],
    words: [
      { at: [2, 4], lemma: '口', lemmaReading: 'くち', pos: 'NOUN', meaning: '嘴' },
      { at: [4, 8], lemma: '利く', lemmaReading: 'きく', pos: 'VERB', meaning: '说话' },
    ],
  },
]
let n = 0
let id = ''
beforeEach(async () => {
  setSettings({ recut: true })
  id = `recut${++n}`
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
const cutOf = (index: number) => at(index).words.map((w) => wordText(at(index), w))
const word = (index: number, text: string) => {
  const w = at(index).words.find((x) => wordText(at(index), x) === text)
  if (!w) throw new Error(`没有 ${text}`)
  return w
}
async function explain(index: number, recuts?: ExplainRow['recuts'], more: Partial<ExplainRow> = {}) {
  const s = at(index)
  const native = book().record.explainLang
  const row: ExplainRow = {
    key: explainKey(id, native, s),
    bookId: id,
    native,
    sentenceId: s.id,
    text: s.text,
    tokenHash: s.tokenHash,
    translation: `第${index}句`,
    structure: '',
    words: (s.cut ?? s.words).map((w) => ({ at: w.at, meaning: '意思' })),
    phrases: [],
    grammar: [],
    ...(recuts && { recuts }),
    model: 'm',
    prompt: 7,
    flex: false,
    cost: 0,
    madeAt: ++n,
    ...more,
  }
  await explainTable.put([row])
  showExplains()
}
const speak = async (explainLang: 'zh-Hans' | 'en') => {
  run(updateBook({ bookId: id, explainLang }))
  await loadChapters(id, ['c001'])
}
const edit = (index: number, change: (text: string) => object, translations: string[] = [at(index).translation]) => {
  const s = at(index)
  return run(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations, structure: s.structure, words: s.words.map((w) => ({ ...w, ...change(wordText(s, w)) })) }))
}

/** 只看这一本：别的测试的书里，用户改过的新切法已经算真的词 */
const shelf = () => {
  const { library } = getData()
  return { ...library, find: (lang: string, text: string) => ({ lang, lemma: text, places: library.find(lang, text)?.places.filter((p) => p.book.id === id) ?? [] }) }
}

describe('AI 重新切过的词', () => {
  test('按新的切法显示，原文、分词指纹和没有切错的词不动', async () => {
    const before = at(0)
    await explain(0, RECUT)
    expect(cutOf(0)).toEqual(['もう', 'くち', 'きかない'])
    expect(word(0, 'きかない')).toMatchObject({ lemma: '利く', lemmaReading: 'きく', pos: 'VERB', meaning: '说话' })
    expect(word(0, 'もう').meaning).toBe('意思')
    expect(at(0)).toMatchObject({ text: before.text, tokenHash: before.tokenHash, explained: 'yes' })
    expect(at(0).cut?.map((w) => w.lemma)).toEqual(before.words.map((w) => w.lemma))
    expect(getData().library.words.has('ja:くちい')).toBe(false)
    expect(getData().library.words.has('ja:利く')).toBe(true)
  })
  test('收藏的是新切出来的词；重新解释时没有再指出，就回到原来的', async () => {
    await explain(0, RECUT)
    run(addFavorite(wordDraft(getData().library, { book: book(), index: 0 }, word(0, 'きかない'))))
    expect(getData().records.favorites.get(favoriteId('word', 'ja', '利く', 'きく'))).toMatchObject({ text: '利く', meaning: '说话' })
    await explain(0)
    expect(cutOf(0)).toEqual(['もう', 'くちき', 'か', 'ない'])
  })
  test('自己改过的词在切错的那一段里，整段都不换', async () => {
    edit(0, (text) => (text === 'くちき' ? { meaning: '我写的' } : {}))
    await explain(0, RECUT)
    expect(cutOf(0)).toEqual(['もう', 'くちき', 'か', 'ない'])
    expect(word(0, 'くちき').meaning).toBe('我写的')
  })
  test('只改译文，不把新的切法当成自己写的', async () => {
    await explain(0, RECUT)
    const key = explainKey(id, 'zh-Hans', at(0))
    edit(0, () => ({}), ['我的译文'])
    expect(at(0).translation).toBe('我的译文')
    expect(cutOf(0)).toEqual(['もう', 'くち', 'きかない'])
    expect(explainKey(id, 'zh-Hans', at(0))).toBe(key)
    await explain(0)
    expect(cutOf(0)).toEqual(['もう', 'くちき', 'か', 'ない'])
  })
  test('改新切出来的词：改的留下，这一段按新的切法存，整句的解释还在', async () => {
    await explain(0, RECUT)
    edit(0, (text) => (text === 'きかない' ? { meaning: '不搭理' } : {}))
    expect(cutOf(0)).toEqual(['もう', 'くち', 'きかない'])
    expect(word(0, 'きかない')).toMatchObject({ lemma: '利く', meaning: '不搭理' })
    expect(word(0, 'くち').meaning).toBe('嘴')
    expect(at(0)).toMatchObject({ translation: '第0句', explained: 'yes' })
    expect(at(0).tokenHash).toBe(tokenHashOf(at(0).cut ?? at(0).words))
  })
  test('和下一句合并以后还在，位置也对', async () => {
    await explain(1)
    await explain(2, [
      {
        at: [0, 2],
        words: [
          { at: [0, 1], lemma: 'く', pos: 'X', meaning: '前' },
          { at: [1, 2], lemma: 'ち', pos: 'X', meaning: '后' },
        ],
      },
    ])
    run(mergeSentence({ bookId: id, sentenceId: at(1).id }))
    expect(cutOf(1)).toEqual(['雨', 'が', '降る', 'く', 'ち', 'が', 'ない'])
    expect(at(1).tokenHash).toBe(tokenHashOf(at(1).cut ?? []))
  })
  test('改写别的句子时，不借用 AI 切出来的词', async () => {
    await explain(0, RECUT)
    const [found] = tokenize('きかない', { ...language('ja'), words: () => [[0, 4]] }, shelf())
    expect(found).toMatchObject({ lemma: 'きかない', pos: 'X' })
  })
  test('别处本来就有这个词的，跳过 AI 切出来的那一处，借真的那一处', async () => {
    await explain(0, RECUT)
    // 「くち」在第 1 句是 AI 切出来的，在第 3 句本来就有
    const places = [0, 2].map((index) => ({ book: book(), index, word: word(index, 'くち') }))
    const [borrowed] = tokenize('くち', { ...language('ja'), words: () => [[0, 2]] }, { ...getData().library, find: () => ({ lang: 'ja', lemma: 'くち', places }) })
    expect(borrowed).toMatchObject({ lemma: 'くち', pos: 'NOUN', meaning: '' })
  })
  test('在一种解释语言里改新切的词，另一种语言里给原来的词写的意思不丢', async () => {
    edit(0, (text) => (text === 'くちき' ? { meaning: '我写的' } : {}))
    await speak('en')
    await explain(0, RECUT)
    expect(cutOf(0)).toEqual(['もう', 'くち', 'きかない'])
    edit(0, (text) => (text === 'きかない' ? { meaning: 'will not talk' } : {}))
    expect(word(0, 'きかない').meaning).toBe('will not talk')
    await speak('zh-Hans')
    expect(cutOf(0)).toEqual(['もう', 'くち', 'きかない'])
    expect(at(0).phrases).toContainEqual({ at: [2, 5], meaning: '我写的' })
  })
  test('编辑窗口开着时换了解释语言，不把别的语言的译文存进来', async () => {
    await explain(0, RECUT, { translation: '中文译文' })
    const opened = at(0)
    const from = { native: 'zh-Hans', translation: opened.translation, structure: opened.structure, words: opened.words }
    await speak('en')
    await explain(0, RECUT, { translation: 'English line' })
    run(editSentence({ bookId: id, sentenceId: opened.id, texts: [opened.text], translations: [opened.translation], structure: '', words: opened.words.map((w) => (wordText(opened, w) === 'きかない' ? { ...w, meaning: '不搭理' } : w)), from }))
    await speak('zh-Hans')
    expect(at(0).translation).not.toBe('English line')
    expect(word(0, 'きかない').meaning).toBe('不搭理')
  })
  test('还缺词的一句，改了新切的词以后仍然说缺，补得上', async () => {
    await explain(0, RECUT, { words: [] })
    expect(at(0).explained).toBe('part')
    edit(0, (text) => (text === 'きかない' ? { meaning: '不搭理' } : {}))
    expect(word(0, 'もう').meaning).toBe('')
    expect(at(0).explained).toBe('part')
  })
  test('重新解释以后词的切法变了，以前收藏的仍然回得到那一句', async () => {
    run(addFavorite(wordDraft(getData().library, { book: book(), index: 0 }, word(0, 'くちき'))))
    await explain(0, RECUT)
    run(addFavorite(wordDraft(getData().library, { book: book(), index: 0 }, word(0, 'きかない'))))
    const placeOf = (key: string) => {
      const f = getData().records.favorites.get(key)
      if (!f) throw new Error(`没有收藏 ${key}`)
      return favoritePlace(getData().library, f)?.index
    }
    const [wrong, right] = [favoriteId('word', 'ja', 'くちい'), favoriteId('word', 'ja', '利く', 'きく')]
    expect([placeOf(wrong), placeOf(right)]).toEqual([0, 0])
    await explain(0)
    expect([placeOf(wrong), placeOf(right)]).toEqual([0, 0])
  })
  test('自己写过意思的词挡住了重切，仍然知道哪些词是自己写的', async () => {
    edit(0, (text) => (text === 'くちき' ? { meaning: '我写的' } : {}))
    await explain(0, RECUT)
    expect(at(0).cut?.map((w) => w.meaning)).toEqual(['', '我写的', '', ''])
    await explain(0)
    expect(at(0).cut?.map((w) => w.meaning)).toEqual(['', '我写的', '', ''])
  })
})

describe('阅读设置里的开关', () => {
  const ORIGINAL = ['もう', 'くちき', 'か', 'ない']
  const NEW = ['もう', 'くち', 'きかない']
  test('关着时照原来的切法，存着的不丢；打开马上换，不用重新解释', async () => {
    setSettings({ recut: false })
    await explain(0, RECUT)
    await explain(1)
    expect(cutOf(0)).toEqual(ORIGINAL)
    expect(at(0)).toMatchObject({ explained: 'yes', translation: '第0句' })
    expect(word(0, 'くちき').meaning).toBe('意思')
    const places = () => shelf().find('ja', '利く').places
    expect(places()).toEqual([])
    const other = at(1)
    setSettings({ recut: true })
    expect(cutOf(0)).toEqual(NEW)
    expect(places()).toHaveLength(1)
    // 没有重新切过的句子还是原来那一份，画面不用重画
    expect(at(1)).toBe(other)
    setSettings({ recut: false })
    expect(cutOf(0)).toEqual(ORIGINAL)
    expect(at(1)).toBe(other)
  })
  test('关掉以后，原来那几个词没有意思的，说还缺词', async () => {
    await explain(0, RECUT, { words: [{ at: [0, 2], meaning: '已经' }] })
    expect(at(0).explained).toBe('yes')
    setSettings({ recut: false })
    expect(at(0).explained).toBe('part')
  })
  test('关着时改译文、合并两句，都不弄丢存着的切法', async () => {
    await explain(0, RECUT)
    await explain(1)
    setSettings({ recut: false })
    edit(0, () => ({}), ['我的译文'])
    expect(cutOf(0)).toEqual(ORIGINAL)
    run(mergeSentence({ bookId: id, sentenceId: at(0).id }))
    expect(cutOf(0)).toEqual([...ORIGINAL, '雨', 'が', '降る'])
    expect(word(0, 'くちき').meaning).toBe('意思')
    setSettings({ recut: true })
    expect(cutOf(0)).toEqual([...NEW, '雨', 'が', '降る'])
  })
  test('开着时合并过的，关掉以后缺的意思补得上', async () => {
    await explain(0, RECUT)
    await explain(1)
    run(mergeSentence({ bookId: id, sentenceId: at(0).id }))
    expect(at(0).explained).toBe('yes')
    setSettings({ recut: false })
    expect(cutOf(0)).toEqual([...ORIGINAL, '雨', 'が', '降る'])
    expect(word(0, 'くちき').meaning).toBe('')
    expect(at(0).explained).toBe('part')
  })
  test('自己改过的新切法是用户写的，关掉也留着', async () => {
    await explain(0, RECUT)
    edit(0, (text) => (text === 'きかない' ? { meaning: '不搭理' } : {}))
    setSettings({ recut: false })
    expect(cutOf(0)).toEqual(NEW)
    expect(word(0, 'きかない').meaning).toBe('不搭理')
  })
})
