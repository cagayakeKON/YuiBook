import 'fake-indexeddb/auto'
import { beforeAll, expect, test, vi } from 'vitest'
import { explainKey, explainPrefix, getData, setSettings } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import * as platform from '../../platform/index.ts'
import { shelve } from '../../testing/book.ts'
import { fakeText } from '../../testing/explain.ts'
import { readSample } from '../../testing/shelf.ts'
import { queue } from '../queue/index.ts'
import { type ExplainAim, explainJob, registerExplain, startExplain } from './chapter.ts'
import { simplify } from './simpler.ts'

const sent: { itemId: string; body?: string }[][] = []
const handoff = vi.hoisted(() => vi.fn())
vi.mock('../native/index.ts', async (original) => ({ ...(await original<typeof import('../native/index.ts')>()), handoffNativeAiBatch: handoff, settleNativeAi: async () => undefined, currentExplainModelId: () => 'strict/model' }))

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})

test('后台队列里整批被退回：换成不带重新切词的格式再排一次，只排没做成的；还是不行才算失败', async () => {
  setSettings({ recut: true })
  vi.spyOn(platform, 'hasNativeAiQueue').mockReturnValue(true)
  const t = fakeText()
  registerExplain({ ask: t.ask, table: t.table, now: t.now, names: { of: async () => [], prepare: async () => 0 }, keep: () => undefined, stayAwake: () => () => undefined })
  const put = async (id: string) => {
    const book = getData().library.book(id)
    await t.table.put(
      (book?.sentences ?? []).flatMap((s) =>
        s ? [{ key: explainKey(id, 'zh-Hans', s), bookId: id, native: 'zh-Hans', sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, translation: '译文', structure: '', words: s.words.map((w) => ({ at: w.at, meaning: '意' })), phrases: [], grammar: [], model: 'm', prompt: 7, flex: false, cost: 0, madeAt: 1 }] : [],
      ),
    )
  }
  handoff.mockImplementation(async ({ bookId, items }: { bookId: string; items: { itemId: string; body?: string }[] }) => {
    sent.push(items)
    if (bookId === 'native-plain') return { done: 0, failed: 1, status: 'failed', settled: true }
    if (sent.length === 1) {
      simplify('strict/model')
      return { done: 0, failed: 1, status: 'failed', settled: true }
    }
    if (bookId === 'native-bad') return { done: 0, failed: 1, status: 'failed', settled: true }
    await put(bookId)
    return { done: 1, failed: 0, status: 'done', settled: true }
  })
  const start = async (bookId: string) => {
    await shelve(bookId, [['雨/NOUN が/ADP 降る/VERB 。/PUNCT', '雪/NOUN だ/AUX']])
    const aim: ExplainAim = { bookId, chapterId: 'c001', native: 'zh-Hans', speed: 'fast', since: 0 }
    await startExplain(aim, { left: 2, total: 2 })
    return queue.jobs.getState()[explainJob(aim)]
  }
  // 没有打开“AI 自动修正分词”：本来就不带，被退回也不用再排
  setSettings({ recut: false })
  expect((await start('native-plain'))?.state).toBe('failed')
  expect(sent.splice(0).map((items) => items.map((it) => it.body?.includes('recuts')))).toEqual([[false]])
  setSettings({ recut: true })
  const job = await start('native-good')
  expect(job?.state).not.toBe('failed')
  expect(sent.map((items) => items.map((it) => it.body?.includes('recuts')))).toEqual([[true], [false]])
  expect(await t.table.under(explainPrefix('native-good', 'zh-Hans'))).toHaveLength(2)
  // 已经是简单的格式还被退回，就不再排了
  expect((await start('native-bad'))?.state).toBe('failed')
  expect(sent).toHaveLength(3)
})
