import 'fake-indexeddb/auto'
import { tokenHashOf } from '@yuibook/shared'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { connectCloud } from '../../data/content/cloud.ts'
import { contentStore, dataStore, editSentence, explainKey, explainPrefix, explainTable, getData, loadAround, loadChapters, removeBook, run as runCommand, showExplains, sumOf, updateBook } from '../../data/index.ts'
import { createJobTable } from '../../data/jobs/index.ts'
import { startData } from '../../data/start.ts'
import { diagnostics } from '../../diagnostics.ts'
import { shelve } from '../../testing/book.ts'
import { answerTo, type FakeText, fakeText, textOf } from '../../testing/explain.ts'
import { readSample } from '../../testing/shelf.ts'
import { createQueue, queue } from '../queue/index.ts'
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

test('引擎异常 人名缓存读失败不得重新计费或永久记为空表', async () => {
  const t = fakeText()
  const id = await fresh([['雪乃/PROPN 雪乃/PROPN 雪乃/PROPN']])
  const files = { ...contentStore, read: vi.fn(contentStore.read).mockRejectedValueOnce(new Error('detail')) }
  const names = createNames(t.ask, files)
  registerExplain(toolsOf(t, { names }))
  const aim = aimAt(id)
  await startExplain(aim, { left: 1, total: 1 })
  expect(t.asked).toHaveLength(0)
  expect(queue.jobs.getState()[explainJob(aim)]).toMatchObject({ state: 'failed', error: 'storage.cache' })
  await names.of(book(id), '雪乃')
  expect(files.read).toHaveBeenCalledTimes(2)
})

test('引擎异常 补词没有回答保留译文且仅记一次可选步骤失败', async () => {
  diagnostics.open('')
  const t = fakeText()
  const id = await fresh([LINES.slice(5, 6)])
  t.service.answer = async (ask) => {
    if (t.asked.length > 1) throw new Error('private-error')
    return { text: answerTo(textOf(ask), () => ({ words: { 降る: '' } })) }
  }
  await finish(t, aimAt(id))
  expect(await rowsOf(t, id)).toHaveLength(1)
  expect(t.asked).toHaveLength(2)
  expect(diagnostics.export().match(/ai\.optional/g)).toHaveLength(1)
  expect(diagnostics.export()).not.toContain('private-error')
  expect(diagnostics.notices.getState()).toEqual([])
})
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
  test('整章准备跳过没有成分的旧解释，只查还没有做过的句子', async () => {
    const id = await fresh([LINES.slice(0, 2)])
    const before = fakeText()
    await finish(before, aimAt(id))
    const [first] = await rowsOf(before, id)
    if (!first) throw new Error('没有缓存')
    const old = { ...first, prompt: 4, syntax: undefined }
    const t = fakeText()
    await t.table.put([old])
    await finish(t, aimAt(id))
    expect(asked(t)).toEqual([[2]])
    expect(await t.table.get(old.key)).toEqual(old)
  })
  test('只改译文后重新导入，同文换分词只补受影响的句子，手写译文仍在', async () => {
    const old = '高校生 が/ADP 来た/VERB'
    const changed = '高校 生 が/ADP 来た/VERB'
    const id = await fresh([[old, old, old]])
    const t = fakeText()
    const prepare = async () => {
      await finish(t, aimAt(id), { table: explainTable })
      showExplains()
    }
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => ({ structure: '旧结构' })) })
    await prepare()
    const s = book(id).sentences[0]
    if (!s) throw Error('没有第一句')
    expect(s.structure).toBe('旧结构')
    runCommand(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: ['我的译文'], structure: s.structure, words: s.words }))
    runCommand(removeBook({ bookId: id }))
    await shelve(id, [[changed, changed, old]])
    const progress = async () => {
      const b = book(id)
      const chapter = b.chapters[0]
      if (!chapter) throw Error('没有章')
      const keys = new Set((await explainTable.under(explainPrefix(id, 'zh-Hans'))).map((r) => r.key))
      return explainedIn(b, chapter, keys)
    }
    const unloaded = await progress()
    await loadChapters(id, ['c001'])
    const [edited, control, same] = book(id).sentences
    expect(control?.explained).toBe('no')
    expect(same?.explained).toBe('yes')
    expect(edited).toMatchObject({ translation: '我的译文', structure: '', tokenHash: control?.tokenHash, explained: 'no' })
    expect(edited?.words).toEqual(control?.words)
    expect(edited?.words.map((w) => w.lemma)).toEqual(['高校', '生', 'が', '来た'])
    expect(unloaded).toEqual({ done: 1, total: 3 })
    expect(await progress()).toEqual(unloaded)
    expect(t.asked).toHaveLength(1)
    // 旧编辑框也只能提交手写的变化，不能把已过时的切法一起写回来。
    runCommand(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: ['又改过的译文'], structure: s.structure, words: s.words, from: { native: 'zh-Hans', translation: s.translation, structure: s.structure, words: s.words } }))
    expect(book(id).sentences[0]?.words).toEqual(control?.words)
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => ({ structure: '新结构' })) })
    await prepare()
    expect(t.texts()[1]?.match(/^\[\d+\] 高校生/gm)).toHaveLength(2)
    expect(book(id).sentences[0]).toMatchObject({ translation: '又改过的译文', structure: '新结构', explained: 'yes' })
    expect(book(id).sentences[0]?.words[0]?.meaning).toContain('高校')
    expect(await progress()).toEqual({ done: 3, total: 3 })
    dataStore.setContent([[id, await contentStore.load(book(id).record)]])
    expect(await progress()).toEqual({ done: 3, total: 3 })
    await prepare()
    expect(t.asked).toHaveLength(2)
  })
  test('排队期间改了原形读音，跳过旧分词，下次只请求改过的一句', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(0, 3)])
    const it = await openExplain(explainJob(aimAt(id)), toolsOf(t))
    const s = book(id).sentences[1]
    if (!s || !it) throw Error('没有准备好第二句')
    runCommand(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: [], structure: '', words: s.words.map((w, i) => (i ? w : { ...w, lemmaReading: 'あめ' })) }))
    while (await it.step());
    await it.close()
    expect(asked(t)).toEqual([[1, 3]])
    await finish(t, aimAt(id))
    expect(asked(t)).toEqual([[1, 3], [2]])
  })
  test('改一处词性后只补这一句；未加载时也不把旧版本算入进度，撤销直接复用', async () => {
    const id = await fresh([LINES.slice(0, 3)])
    const t = fakeText()
    const prepare = () => finish(t, aimAt(id), { table: explainTable })
    await prepare()
    showExplains()
    const s = book(id).sentences[1]
    if (!s) throw Error('没有第二句')
    const oldKeys = new Set((await explainTable.under(explainPrefix(id, 'zh-Hans'))).map((r) => r.key))
    const undo = runCommand(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: [s.translation], structure: s.structure, words: s.words.map((w, i) => (i ? w : { ...w, pos: 'PROPN' })) }))
    expect(book(id).sentences.map((s) => s?.explained)).toEqual(['yes', 'no', 'yes'])
    const record = book(id).record
    dataStore.setContent([[id, await contentStore.load(record)]])
    const chapter = book(id).chapters[0]
    if (!chapter) throw Error('没有章')
    expect(chapter.blocks).toBeNull()
    expect(planExplain(book(id), chapter, oldKeys)).toMatchObject({ left: 1, total: 3 })
    expect(asked(t)).toEqual([[1, 2, 3]])
    await prepare()
    showExplains()
    expect(book(id).sentences.map((s) => s?.explained)).toEqual(['yes', 'yes', 'yes'])
    undo()
    expect(book(id).sentences[1]).toEqual(s)
    await prepare()
    expect(asked(t)).toEqual([[1, 2, 3], [2]])
  })
  test('一次 20 句，每句都有；再来一次不请求；花的钱和用量对得上', async () => {
    const t = fakeText()
    const id = await fresh()
    const unloaded = book(id)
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
    const have = new Set(rows.map((r) => r.key))
    const chapter = unloaded.chapters[0]
    if (!chapter) throw new Error('没有章')
    expect(explainedIn(unloaded, chapter, have)).toEqual({ done: 65, total: 65 })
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
  test('准备整章时，用户跳读许多章也不丢失正在处理的正文。结束后允许释放', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(0, 2), ...Array.from({ length: 18 }, () => ['雨/NOUN'])])
    const it = await openExplain(explainJob(aimAt(id)), toolsOf(t))
    const chapters = book(id).chapters.map((c) => c.id)
    await loadChapters(id, chapters.slice(2, 16))
    while (await it?.step());
    await it?.close()
    expect(await rowsOf(t, id)).toHaveLength(2)
    await loadChapters(id, chapters.slice(16))
    expect(book(id).sentences[0]).toBeUndefined()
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
  test('准备中另一个章节读取失败不能误报完成，重试先重读缓存', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 6)])
    const aim = aimAt(id)
    const runner = await openExplain(explainJob(aim), toolsOf(t))
    const content = getData().content.get(id)
    if (!content || !runner) throw new Error('缺少章节')
    dataStore.setContent([[id, { ...content, explanationState: 'failed' }]])
    await expect(runner.step()).rejects.toThrow('storage.cache')
    await runner.close()
    expect(t.asked).toHaveLength(0)
    await finish(t, aim)
    expect(book(id).explanationState).toBeUndefined()
    expect(t.asked).toHaveLength(1)
  })
  test('切换语言自动暂停运行和排队中的任务，已发的只存旧语言，切回手动继续', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 6), LINES.slice(6, 7), LINES.slice(7, 8)])
    registerExplain(toolsOf(t))
    const first = aimAt(id)
    const next = aimAt(id, { chapterId: 'c002', speed: 'flex' })
    const last = aimAt(id, { chapterId: 'c003' })
    const plan = { left: 1, total: 1 }
    const state = (aim: ExplainAim) => queue.jobs.getState()[explainJob(aim)]?.state
    await startExplain(first, plan)
    const wait = Promise.withResolvers<void>()
    t.service.answer = async (ask) => {
      await wait.promise
      return { text: answerTo(textOf(ask)) }
    }
    const running = startExplain(next, plan)
    const waiting = startExplain(last, plan)
    await vi.waitFor(() => expect(t.asked).toHaveLength(2))
    const undo = runCommand(updateBook({ bookId: id, explainLang: 'ja' }))
    expect([first, next, last].map(state)).toEqual(['done', 'paused', 'paused'])
    queue.resume(explainJob(next))
    queue.resumeAll()
    hurry(explainJob(next))
    wait.resolve()
    await Promise.all([running, waiting])
    expect([next, last].map(state)).toEqual(['paused', 'paused'])
    expect(t.asked).toHaveLength(2)
    expect(await rowsOf(t, id)).toHaveLength(2)
    expect(await t.table.under(explainPrefix(id, 'ja'))).toEqual([])
    undo()
    expect([next, last].map(state)).toEqual(['paused', 'paused'])
    await vi.waitFor(() => expect(book(id).explanationState).toBeUndefined())
    queue.resume(explainJob(next))
    queue.resume(explainJob(last))
    await vi.waitFor(() => expect([next, last].map(state)).toEqual(['done', 'done']))
    expect(t.asked).toHaveLength(3)
  })
  test.each(['本页', '另一页'])('暂停后立即在%s继续，先存完在途的两批，整章只付两次钱', async (where) => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 26)])
    const key = explainJob(aimAt(id))
    const name = `jobs-${id}`
    const here = createQueue(createJobTable(name), name)
    const there = createQueue(createJobTable(name), name)
    for (const tab of [here, there]) tab.register('explain', { lane: 'paid', open: ({ id }, running) => openExplain(id, toolsOf(t), running) })
    const next = where === '本页' ? here : there
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    t.service.answer = async (ask) => {
      await (t.asked.length === 1 ? first : second).promise
      return { text: answerTo(textOf(ask)) }
    }
    const rest = here.add({ id: key, bookId: id, kind: 'explain', done: 0, total: 21 })
    await vi.waitFor(() => expect(t.asked).toHaveLength(2))
    here.pause(key)
    first.resolve()
    await vi.waitFor(() => expect(next.jobs.getState()[key]?.done).toBeGreaterThan(0))
    next.resume(key)
    await vi.waitFor(async () => expect(await rowsOf(t, id)).toHaveLength(20))
    second.resolve()
    await rest
    await vi.waitFor(() => expect(next.jobs.getState()[key]?.state).toBe('done'))
    expect(asked(t).flat()).toEqual(Array.from({ length: 21 }, (_, i) => i + 6))
    expect(await rowsOf(t, id)).toHaveLength(21)
    expect(next.jobs.getState()[key]?.cost).toBeCloseTo(0.02)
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
  test('连续漏句只补缺失项，最后拆成单句，只记录失败原句', async () => {
    diagnostics.open('retry-test')
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 9)])
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), (text) => (text.includes('第8日') || (t.asked.length <= 2 && text.includes('第7日')) ? null : {})) })
    await expect(finish(t, aimAt(id))).rejects.toThrow('explain.bad')
    expect(asked(t)).toEqual([[6, 7, 8, 9], [7, 8], [7], [8]])
    expect(await rowsOf(t, id)).toHaveLength(3)
    expect(diagnostics.export()).toContain('第8日')
    expect(diagnostics.export()).not.toContain('第7日')
    diagnostics.open('')
  })
  test('总是写错的那一句，试三次就不再试，别的照常', async () => {
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 10)])
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), (text) => (text.includes('第8日') ? { translation: '雨が降っているのだ。' } : {})) })
    await expect(finish(t, aimAt(id))).rejects.toThrow('explain.bad')
    expect(t.asked).toHaveLength(3)
    expect(await rowsOf(t, id)).toHaveLength(4)
  })
  test('流式收到两句，只有一句存好时任务停下，重试只补存，继续不重问', async () => {
    diagnostics.open('')
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 7)])
    const aim = aimAt(id)
    const put = t.table.put
    t.table.put = async (rows) => {
      if (rows[0]?.sentenceId === 'c001-0002') throw new DOMException('full', 'QuotaExceededError')
      return put(rows)
    }
    t.service.answer = async (ask, onText) => {
      const text = answerTo(textOf(ask))
      onText(text)
      return { text }
    }
    registerExplain(toolsOf(t))
    await startExplain(aim, { left: 2, total: 2 })
    expect(queue.jobs.getState()[explainJob(aim)]).toMatchObject({ state: 'failed', done: 1, total: 2, error: 'space' })
    expect(await rowsOf(t, id)).toHaveLength(1)
    expect(asked(t)).toEqual([[6, 7]])

    t.table.put = put
    const retry = diagnostics.notices.getState().find((n) => n.code === 'storage.paid')?.retry
    expect(retry).toBeTypeOf('function')
    await retry?.()
    expect(await rowsOf(t, id)).toHaveLength(2)
    expect((await rowsOf(t, id)).every((row) => row.cost > 0 && row.model === 'google/text')).toBe(true)
    await startExplain(aim, { left: 1, total: 2 })
    expect(asked(t)).toEqual([[6, 7]])
    expect(await rowsOf(t, id)).toHaveLength(2)
    expect(queue.jobs.getState()[explainJob(aim)]).toMatchObject({ state: 'done', done: 2 })
  })
  test('非流式整批写入失败，保留后面几句的回答，重试到一半也不重复已成功的写入', async () => {
    diagnostics.open('')
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 9)])
    const aim = aimAt(id)
    const put = t.table.put
    t.table.put = async () => {
      throw new Error('disk')
    }
    registerExplain(toolsOf(t))
    await startExplain(aim, { left: 4, total: 4 })
    expect(queue.jobs.getState()[explainJob(aim)]?.state).toBe('failed')
    const retry = diagnostics.notices.getState()[0]?.retry
    const saved: string[] = []
    let failed = false
    t.table.put = async (rows) => {
      if (!failed && saved.length) {
        failed = true
        throw new Error('disk')
      }
      saved.push(...rows.map((r) => r.key))
      return put(rows)
    }
    await expect(retry?.()).rejects.toThrow('disk')
    await retry?.()
    expect(saved).toHaveLength(4)
    expect(new Set(saved).size).toBe(4)
    expect(t.asked).toHaveLength(1)
  })
  test('整批返回时其中一句写入失败，进度仍算上后面存好的句子', async () => {
    diagnostics.open('')
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 9)])
    const aim = aimAt(id)
    vi.spyOn(t.table, 'put').mockRejectedValueOnce(new Error('disk'))
    registerExplain(toolsOf(t))
    await startExplain(aim, { left: 4, total: 4 })
    expect(queue.jobs.getState()[explainJob(aim)]).toMatchObject({ state: 'failed', done: 3 })
    await diagnostics.notices.getState()[0]?.retry?.()
    expect(await rowsOf(t, id)).toHaveLength(4)
    expect(t.asked).toHaveLength(1)
  })
  test('流式回答结束前就补存成功，回答结束仍补全费用', async () => {
    diagnostics.open('')
    const t = fakeText()
    const id = await fresh([LINES.slice(5, 7)])
    vi.spyOn(t.table, 'put').mockRejectedValueOnce(new Error('disk'))
    t.service.answer = async (ask, onText) => {
      const text = answerTo(textOf(ask))
      onText(text)
      await vi.waitFor(() => expect(diagnostics.notices.getState()[0]?.retry).toBeTypeOf('function'))
      await diagnostics.notices.getState()[0]?.retry?.()
      return { text }
    }
    registerExplain(toolsOf(t))
    await startExplain(aimAt(id), { left: 2, total: 2 })
    expect((await rowsOf(t, id)).every((row) => row.cost > 0)).toBe(true)
    expect(t.asked).toHaveLength(1)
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
            key: explainKey(id, 'zh-Hans', s),
            tokenHash: s.tokenHash,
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
  test('没有读进来的章，按目录中的原文和分词版本算还差多少', async () => {
    const id = await fresh([LINES, LINES])
    const chapter = book(id).chapters[1]
    if (!chapter) throw new Error('没有章')
    expect(planExplain(book(id), chapter, new Set())).toEqual({ left: 65, total: 65, letters: chapter.characters })
    const [pack] = await contentStore.loadText(book(id).record, [chapter.id])
    const another = pack?.sentences[33]
    if (!pack || !another) throw Error('缺了第 34 句')
    const half = new Set(pack.sentences.slice(0, 33).map((s) => explainKey(id, 'zh-Hans', s)))
    half.add(explainKey(id, 'zh-Hans', { ...another, tokenHash: tokenHashOf([]) }))
    half.add(explainKey(id, 'zh-Hans', { ...another, text: '改之前' }))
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
  test('人名翻译收费后缓存失败，停止后续请求，弹窗只补存人名表', async () => {
    diagnostics.open('')
    const t = fakeText()
    const id = await fresh([NAMED])
    const files = { ...contentStore, put: vi.fn(contentStore.put).mockRejectedValueOnce(new Error('disk')) }
    registerExplain(toolsOf(t, { names: createNames(t.ask, files) }))
    const aim = aimAt(id)
    await startExplain(aim, { left: 3, total: 3 })
    expect(queue.jobs.getState()[explainJob(aim)]?.state).toBe('failed')
    await diagnostics.notices.getState()[0]?.retry?.()
    expect(files.put).toHaveBeenCalledTimes(2)
    expect(t.asked).toHaveLength(1)
  })
})
test('应用自己用的那张表和画面连着', async () => {
  const id = await fresh([LINES.slice(5, 8)])
  await loadAround(id, 0)
  const t = fakeText()
  await finish(t, aimAt(id), { table: explainTable })
  await expect.poll(() => book(id).sentences.map((s) => s?.explained)).toEqual(['yes', 'yes', 'yes'])
})
