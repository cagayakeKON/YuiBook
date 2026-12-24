import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { connectCloud } from '../../data/content/cloud.ts'
import { contentStore, explainPrefix, explainTable, getData, loadAround, sumOf } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { shelve } from '../../testing/book.ts'
import { answerTo, type FakeText, fakeText, textOf } from '../../testing/explain.ts'
import { readSample } from '../../testing/shelf.ts'
import { queue } from '../queue/index.ts'
import { costPerLetter, type ExplainAim, type ExplainChapterTools, explainedIn, explainJob, hurry, openExplain, planExplain, readExplainJob, registerExplain, startExplain } from './chapter.ts'
import { countNames, createNames } from './names.ts'

const aimAt = (bookId: string, more: Partial<ExplainAim> = {}): ExplainAim => ({ bookId, chapterId: 'c001', native: 'zh-Hans', speed: 'fast', since: 0, ...more })
const book = (id: string) => {
  const b = getData().library.book(id)
  if (!b) throw new Error('没有这本书')
  return b
}
/** 65 句，每句都不一样；第 5 句没有字 */
const LINES = Array.from({ length: 65 }, (_, n) => (n === 4 ? '……/PUNCT' : `雨/NOUN//雨${n} が/ADP 第${n + 1}/NUM 日/NOUN 降る/VERB 。/PUNCT`))
let count = 0
const fresh = async (chapters: readonly (readonly string[])[] = [LINES]) => {
  const id = `book${++count}`
  await shelve(id, chapters)
  return id
}
const toolsOf = (t: FakeText, more: Partial<ExplainChapterTools> = {}): ExplainChapterTools => ({ ask: t.ask, table: t.table, now: t.now, names: { of: async () => [], prepare: async () => 0 }, keep: () => undefined, stayAwake: () => () => undefined, ...more })
async function finish(t: FakeText, aim: ExplainAim, more: Partial<ExplainChapterTools> = {}) {
  const it = await openExplain(explainJob(aim), toolsOf(t, more))
  let cost = 0
  let last = { done: 0, total: 0 }
  for (let step = await it?.step(); step; step = await it?.step()) {
    cost += step.cost ?? 0
    last = step
  }
  it?.close()
  return { cost, last }
}
const rowsOf = (t: FakeText, id: string) => t.table.under(explainPrefix(id, 'zh-Hans'))
const shape = async (t: FakeText, id: string) => (await rowsOf(t, id)).map(({ sentenceId, text, words, refused }) => ({ sentenceId, text, words, refused }))
/** 每次请求里各是哪几句 */
const asked = (t: FakeText) => t.texts().map((x) => [...x.matchAll(/^\[\d+\] 雨が第(\d+)/gm)].map((m) => Number(m[1])))

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})

test('编号里写着要做什么，读得回来', () => {
  const aim = aimAt('a/b', { chapterId: 'c 1', speed: 'flex', since: 12 })
  expect(readExplainJob(explainJob(aim))).toEqual(aim)
  expect(readExplainJob('speech/a/c001/Kore/0')).toBeNull()
})

describe('准备一章', () => {
  test('一次 20 句，每句都有；再来一次不请求；花的钱和用量对得上', async () => {
    const t = fakeText()
    const id = await fresh()
    const { cost, last } = await finish(t, aimAt(id))
    expect(asked(t).map((x) => x.length)).toEqual([20, 20, 20, 4])
    expect(last).toMatchObject({ done: 64, total: 64 })
    const rows = await rowsOf(t, id)
    // 没有字的那句也记一行，不用读正文就数得清
    expect(rows).toHaveLength(65)
    expect(rows.find((r) => r.sentenceId === 'c001-0005')).toMatchObject({ translation: '……', cost: 0 })
    expect(cost).toBeCloseTo(0.04, 5)
    expect(rows.reduce((n, r) => n + r.cost, 0)).toBeCloseTo(0.04, 5)
    expect(sumOf(await t.ledger.since('0000'))).toMatchObject({ requests: 4, cost: expect.closeTo(0.04, 5) })
    const have = new Set(rows.map((r) => r.sentenceId))
    const chapter = book(id).chapters[0]
    if (!chapter) throw new Error('没有章')
    expect(explainedIn(book(id), { ...chapter, blocks: null }, have)).toEqual({ done: 65, total: 65 })
    await finish(t, aimAt(id))
    expect(t.asked).toHaveLength(4)
  })
  test('别的设备做好的先拿来，只做差的', async () => {
    const [there, here] = [fakeText(), fakeText()]
    const id = await fresh()
    await finish(there, aimAt(id))
    const some = (await rowsOf(there, id)).filter((r) => r.sentenceId <= 'c001-0040')
    const files = { need: async () => undefined, under: () => [], has: () => false, listen: async () => null }
    connectCloud({ ...files, freshen: async (bookId) => void (bookId === id && (await here.table.put(some))) })
    await finish(here, aimAt(id)).finally(() => connectCloud(null))
    expect(asked(here).flat()).toEqual(Array.from({ length: 25 }, (_, n) => n + 41))
    expect(await shape(here, id)).toEqual(await shape(there, id))
  })
  test('随机中断 20 次，结果和一次做完的一样；重发的不超过当时在路上的', async () => {
    const id = await fresh([Array.from({ length: 200 }, (_, n) => `雨/NOUN が/ADP 第${n + 1}/NUM 日/NOUN 降る/VERB`)])
    const whole = fakeText()
    await finish(whole, aimAt(id))
    const want = await shape(whole, id)
    const t = fakeText()
    t.service.answer = async (ask, onText) => {
      const text = answerTo(textOf(ask))
      // 分三次传来，前面的先存好
      for (const part of [0.4, 0.8]) {
        onText(text.slice(0, text.length * part))
        await new Promise((go) => setTimeout(go, 1))
      }
      return { text }
    }
    let seed = 7
    for (let n = 0; n < 20; n++) {
      const it = await openExplain(explainJob(aimAt(id)), toolsOf(t))
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      for (let k = seed % 25; k > 0; k--) await it?.step()
      it?.close()
    }
    await finish(t, aimAt(id))
    expect(await shape(t, id)).toEqual(want)
    const sent = asked(t).flat().length
    expect(sent - 200).toBeLessThanOrEqual(20 * 4 * 20)
  })
  test('从正在读的地方往后做，最后补前面的', async () => {
    const t = fakeText()
    const id = await fresh()
    await loadAround(id, 0)
    const { setProgress, run } = await import('../../data/index.ts')
    run(setProgress({ bookId: id, sentenceId: 'c001-0041' }))
    await finish(t, aimAt(id))
    expect(asked(t).map((x) => x[0])).toEqual([41, 61, 1, 22])
  })
  test('一批里有一句被拒绝：对半分开找出来，另外 19 句都有，下次不再问', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 25)])
    t.service.answer = async (ask) => {
      if (textOf(ask).includes('第13日')) throw new Error('content')
      return { text: answerTo(textOf(ask)) }
    }
    await finish(t, aimAt(id))
    const rows = await rowsOf(t, id)
    expect(rows).toHaveLength(20)
    expect(rows.filter((r) => r.refused).map((r) => r.text)).toEqual(['雨が第13日降る。'])
    const before = t.asked.length
    expect(before).toBeLessThanOrEqual(12)
    await finish(t, aimAt(id))
    expect(t.asked).toHaveLength(before)
  })
  test('漏写了几句的，只补那几句；少了的词也一起补', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 15)])
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), (_, n) => (t.asked.length > 1 ? {} : n === 3 ? null : n === 5 ? { words: { 降る: '' } } : {})) })
    await finish(t, aimAt(id))
    expect(asked(t)).toEqual([[6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [10], [8]])
    expect(t.texts()[1]).toContain('missing')
    expect((await rowsOf(t, id)).every((r) => r.words.length === 4)).toBe(true)
  })
  test('总是写错的那一句，试三次就不再试，别的照常', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 10)])
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), (text) => (text.includes('第8日') ? { translation: '雨が降っているのだ。' } : {})) })
    await finish(t, aimAt(id))
    expect(t.asked).toHaveLength(3)
    expect(await rowsOf(t, id)).toHaveLength(4)
  })
  test('一句都没有做成，说没做成', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 10)])
    t.service.answer = async () => ({ text: '{}' })
    await expect(finish(t, aimAt(id))).rejects.toThrow('explain.bad')
  })
  test('传到一半断了，写完的都留着，只补没收到的', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 15)])
    t.service.answer = async (ask) => {
      const text = answerTo(textOf(ask))
      return t.asked.length > 1 ? { text } : { text: text.slice(0, text.indexOf('{"id":7,') + 4), finish: 'cut', spent: null }
    }
    await finish(t, aimAt(id))
    expect(asked(t)[1]).toEqual([12, 13, 14, 15])
    expect(await rowsOf(t, id)).toHaveLength(10)
  })
  test('单独点过、先做好的那句，不盖掉', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 10)])
    t.service.answer = async (ask) => {
      const [row] = (await rowsOf(t, id)).slice(0, 1)
      if (!row) {
        const s = book(id).sentences[2]
        if (!s) throw new Error('没有读进来')
        await t.table.put([
          {
            key: `${explainPrefix(id, 'zh-Hans')}${s.id}/${(await import('@yuibook/shared')).hash(s.text).toString(36)}`,
            bookId: id,
            native: 'zh-Hans',
            sentenceId: s.id,
            text: s.text,
            translation: '点的时候做的',
            structure: '',
            words: [],
            phrases: [],
            grammar: [],
            model: 'm',
            prompt: 1,
            flex: false,
            cost: 0,
            madeAt: 1,
          },
        ])
      }
      return { text: answerTo(textOf(ask)) }
    }
    await finish(t, aimAt(id))
    expect((await rowsOf(t, id)).map((r) => r.translation)).toContain('点的时候做的')
  })
  test('整章重新解释：旧的都换掉，中断以后不会把新的再做一遍', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 45)])
    await finish(t, aimAt(id))
    const first = t.asked.length
    let time = 1000
    const again = { now: () => ++time }
    const it = await openExplain(explainJob(aimAt(id, { since: 1000 })), toolsOf(t, again))
    for (let k = 0; k < 10; k++) await it?.step()
    it?.close()
    await finish(t, aimAt(id, { since: 1000 }), again)
    expect((await rowsOf(t, id)).every((r) => r.madeAt > 1000)).toBe(true)
    expect(t.asked.length - first).toBeLessThanOrEqual(4)
  })
  test('半价的没有空位：停下说明白，换成快的接着做，做好的都在', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 45)])
    t.service.answer = async (ask) => {
      if (ask.pace === 'flex' && t.asked.length > 1) throw new Error('openrouter.busy')
      return { text: answerTo(textOf(ask)) }
    }
    registerExplain(toolsOf(t))
    const aim = aimAt(id, { speed: 'flex' })
    await startExplain(aim, { left: 40, total: 40 })
    expect(queue.jobs.getState()[explainJob(aim)]).toMatchObject({ state: 'failed', error: 'explain.full' })
    hurry(explainJob(aim))
    await expect.poll(() => queue.jobs.getState()[explainJob({ ...aim, speed: 'fast' })]?.state).toBe('done')
    expect(queue.jobs.getState()[explainJob(aim)]).toBeUndefined()
    expect(asked(t).at(-1)).toHaveLength(20)
    expect(await rowsOf(t, id)).toHaveLength(40)
  })
})

describe('估多少钱', () => {
  const model = { id: 'google/text', price: { input: 0.000001, output: 0.00001 } }
  test('没有做过就按价格估；做过的按实际花的，半价的折回原价', async () => {
    const plain = costPerLetter([], model)
    expect(plain).toBeCloseTo(0.000001 * 7 + 0.00001 * 7.1, 9)
    const t = fakeText({ price: 0.02 })
    const id = await fresh()
    await finish(t, aimAt(id, { speed: 'flex' }))
    const rows = await t.table.recent(100)
    expect(costPerLetter(rows, model)).toBeCloseTo((0.08 * 2) / rows.filter((r) => r.cost).reduce((n, r) => n + r.text.length, 0), 6)
    // 换了模型，以前花的就不算数
    expect(costPerLetter(rows, { ...model, id: 'other' })).toBe(plain)
    expect(costPerLetter([], { id: 'x', price: null })).toBeNull()
  })
  test('没有读进来的章，靠存着的编号算还差多少', async () => {
    const id = await fresh([LINES, LINES])
    const chapter = book(id).chapters[1]
    if (!chapter) throw new Error('没有章')
    expect(planExplain(book(id), chapter, new Set())).toEqual({ left: 65, total: 65, letters: chapter.characters })
    const half = new Set(book(id).ids.slice(65, 98))
    expect(planExplain(book(id), chapter, half)).toMatchObject({ left: 32 })
    expect(planExplain(book(id), chapter, half, true)).toMatchObject({ left: 65 })
  })
})

describe('人名怎么翻', () => {
  const NAMED = ['雪乃/PROPN/ゆきの が/ADP 来た/VERB', '雪乃/PROPN/ゆきの は/ADP 雪乃/PROPN/ゆきの だ/AUX', '東京/PROPN/とうきょう へ/ADP 行く/VERB']
  test('出现三次以上的才问，各带两句原文', async () => {
    const id = await fresh([NAMED])
    const [pack] = await contentStore.loadText({ id, sample: false }, ['c001'])
    expect(pack && countNames([pack])).toEqual([{ text: '雪乃', reading: 'ゆきの', examples: ['雪乃が来た', '雪乃は雪乃だ'] }])
  })
  test('一本书只问一次；又多了新的名字，只补新的', async () => {
    const t = fakeText()
    t.service.answer = async (ask) => ({ text: JSON.stringify({ names: [...textOf(ask).matchAll(/^\[(\d+)\] (\S+)/gm)].map((m) => ({ n: Number(m[1]), translation: `译${m[2]}` })) }) })
    const id = await fresh([NAMED])
    const names = createNames(t.ask)
    expect(await names.of(book(id), '雪乃が来た')).toEqual([])
    expect(await names.prepare(book(id))).toBe(0.01)
    expect(await names.prepare(book(id))).toBe(0)
    expect(await createNames(t.ask).of(book(id), '雪乃が来た')).toEqual([{ text: '雪乃', translation: '译雪乃' }])
    expect(await names.of(book(id), '誰も来ない')).toEqual([])
    expect(t.asked).toHaveLength(1)
  })
  test('问不到人名，也照样做这一章', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 10)])
    await finish(t, aimAt(id), { names: { of: async () => [], prepare: () => Promise.reject(new Error('offline')) } })
    expect(await rowsOf(t, id)).toHaveLength(5)
  })
})
test('应用自己用的那张表和画面连着', async () => {
  const id = await fresh([LINES.slice(5, 8)])
  await loadAround(id, 0)
  const t = fakeText()
  await finish(t, aimAt(id), { table: explainTable })
  await expect.poll(() => book(id).sentences.map((s) => s?.explained)).toEqual(['yes', 'yes', 'yes'])
})
