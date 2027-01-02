import 'fake-indexeddb/auto'
import { beforeAll, expect, test, vi } from 'vitest'
import { explainKey, explainTable, getData, loadChapters, run, setSettings, showExplains, updateBook } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { shelve } from '../../testing/book.ts'
import { readSample } from '../../testing/shelf.ts'
import { reader, useReader, watchRecut } from './store.ts'

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})

test('数据一变，点中的词当下就换成现在的第几个，赶在画面重画和重新定位以前', async () => {
  setSettings({ recut: true })
  await shelve('watch', [['もう/ADV くちき/ADJ//くちい か/PART ない/ADJ']])
  await loadChapters('watch', ['c001'])
  const s = getData().library.book('watch')?.sentences[0]
  if (!s) throw new Error('没有句子')
  reader.enter(s.id, 'watch')
  reader.open(s.id, { word: 3 })
  const stop = watchRecut('watch')
  await explainTable.put([
    {
      key: explainKey('watch', 'zh-Hans', s),
      bookId: 'watch',
      native: 'zh-Hans',
      sentenceId: s.id,
      text: s.text,
      tokenHash: s.tokenHash,
      translation: '译文',
      structure: '',
      words: [],
      phrases: [],
      grammar: [],
      recuts: [
        {
          at: [2, 8],
          words: [
            { at: [2, 4], lemma: '口', pos: 'NOUN', meaning: '嘴' },
            { at: [4, 8], lemma: '利く', pos: 'VERB', meaning: '说话' },
          ],
        },
      ],
      model: 'm',
      prompt: 7,
      flex: false,
      cost: 0,
      madeAt: 1,
    },
  ])
  showExplains()
  // 中间没有等：同一时刻就要对
  expect(getData().library.book('watch')?.sentences[0]?.words).toHaveLength(3)
  expect(useReader.getState()).toMatchObject({ open: { word: 2 }, anchor: { word: 2 } })
  const before = useReader.getState()
  run(updateBook({ bookId: 'watch', title: '别的名字' }))
  expect(useReader.getState()).toBe(before)
  // 在阅读设置里关掉，也跟着换回去：「きかない」开头的那个字在「くちき」里
  setSettings({ recut: false })
  expect(getData().library.book('watch')?.sentences[0]?.words).toHaveLength(4)
  expect(useReader.getState()).toMatchObject({ open: { word: 1 }, anchor: { word: 1 } })
  stop()
})
