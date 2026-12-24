import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { editSentence, getData, loadAround, removeBook, run, sumOf } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { diagnostics } from '../../diagnostics.ts'
import { readSample } from '../../testing/shelf.ts'
import { fakeVoice, tone } from '../../testing/voice.ts'
import { queue } from '../queue/index.ts'
import { type Aim, openChapter, planSpeech, readSpeechJob, registerSpeech, speechJob, spokenIn, startSpeech } from './chapter.ts'
import { isSilent, sentencePrefix, sentenceWanted } from './key.ts'

const book = (id: string) => {
  const b = getData().library.book(id)
  if (!b) throw new Error('没有这本书')
  return b
}
const aimAt = (bookId: string, more: Partial<Aim> = {}): Aim => ({ bookId, chapterId: 'c001', voice: 'Kore', since: 0, ...more })
const PRICE = { id: 'google/tts', price: { input: 0.000001, output: 0.00001 } }
const lines = async (id: string) => {
  await loadAround(id, 0)
  return book(id).sentences.flatMap((s) => (s ? [sentenceWanted(book(id), s, 'Kore')] : []))
}
/** 念得短一点，测试快一点 */
const quick = (name?: string) => {
  const v = fakeVoice({}, name)
  v.service.answer = async (text) => tone(text.length * 0.08, { blank: 0.02 })
  return v
}
type Voice = ReturnType<typeof quick>
const toolsOf = (v: Voice, sounds = v.sounds) => ({ sounds, table: v.table, stayAwake: () => () => undefined })
/** 一直做到完 */
async function finish(v: Voice, aim: Aim, sounds = v.sounds) {
  const it = await openChapter(speechJob(aim), toolsOf(v, sounds))
  while (await it?.step());
  it?.close()
}

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})

test('编号里写着要做什么，书名里有斜线也读得回来', () => {
  const aim = { bookId: 'a/b', chapterId: 'c 1', voice: 'Kore', since: 12 }
  expect(readSpeechJob(speechJob(aim))).toEqual(aim)
  expect(readSpeechJob('align/rasho')).toBeNull()
})

describe('生成一章', () => {
  test('朗读存不下来，停在第一批，只有补存才解除同章的付费限制', async () => {
    const v = quick()
    const aim = aimAt('rasho')
    diagnostics.open('')
    const put = v.table.put
    v.table.put = async () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    registerSpeech(toolsOf(v))
    await startSpeech(aim, { left: 99, total: 99 })
    expect(queue.jobs.getState()[speechJob(aim)]?.state).toBe('failed')
    const n = v.asked.length
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThanOrEqual(4)
    expect(diagnostics.notices.getState().filter((x) => x.code === 'storage.paid')).toHaveLength(1)
    diagnostics.dismiss()
    v.table.put = put
    await startSpeech(aim, { left: 99, total: 99 })
    expect(v.asked).toHaveLength(n)
    const retry = diagnostics.notices.getState().find((x) => x.code === 'storage.paid')?.retry
    expect(retry).toBeTypeOf('function')
    await retry?.()
    expect(await v.table.under('s/rasho/')).toHaveLength(n)
    expect(v.asked).toHaveLength(n)
    queue.drop(speechJob(aim))
  })
  test('做完以后整章接成一个文件，每句还是自己的文字；再来一次不请求', async () => {
    const v = quick()
    const aim = aimAt('rasho')
    const all = (await lines('rasho')).filter((w) => !isSilent(w.text))
    const before = await planSpeech(aim, v.table, PRICE)
    expect(before).toMatchObject({ left: all.length, total: all.length })
    expect(before?.dollars).toBeGreaterThan(0)
    await finish(v, aim)
    expect(v.texts().sort()).toEqual(all.map((w) => w.text).sort())
    const rows = await v.table.under(sentencePrefix('rasho', 'Kore'))
    expect(new Set(rows.filter((r) => r.file).map((r) => r.file)).size).toBe(1)
    // 一句接一句，中间没有空也没有重叠
    let at = 0
    for (const w of all) {
      const row = rows.find((r) => r.key === w.key)
      expect(row).toMatchObject({ text: w.text, from: at })
      at = row?.to ?? 0
    }
    const have = new Set(rows.map((r) => r.key.slice(sentencePrefix('rasho', 'Kore').length)))
    const chapter = book('rasho').chapters[0]
    expect(chapter && spokenIn(book('rasho'), chapter, have)).toBe(chapter?.count)
    expect(await planSpeech(aim, v.table, PRICE)).toMatchObject({ left: 0, dollars: 0 })
    const said = v.asked.length
    await finish(v, aim, v.reopen())
    expect(v.asked).toHaveLength(said)
  })

  test('随机中断 20 次，结果和一次做完的一样，没有一句多花钱', async () => {
    const all = (await lines('yume')).filter((w) => !isSilent(w.text))
    const whole = quick()
    await finish(whole, aimAt('yume'))
    const shape = async (v: Voice) => (await v.table.under('s/')).map(({ key, text, from, to }) => ({ key, text, from, to }))
    const want = await shape(whole)

    const v = quick()
    let seed = 7
    const random = (most: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed % most
    }
    for (let n = 0; n < 20; n++) {
      // 每次都是重新打开的应用，手上什么都没有
      const it = await openChapter(speechJob(aimAt('yume')), toolsOf(v, v.reopen()))
      for (let k = random(3); k > 0; k--) await it?.step()
      it?.close()
    }
    await finish(v, aimAt('yume'), v.reopen())
    // 存下来的先后不一样，接起来以后要一样
    expect(await shape(v)).toEqual(want)
    expect(v.asked).toHaveLength(all.length)
    expect(sumOf(await v.ledger.since('0000')).requests).toBe(all.length)
  })

  test('有一句被拒绝，跳过它，别的照常做完', async () => {
    const v = quick()
    const [bad] = await lines('rasho')
    const good = v.service.answer
    v.service.answer = async (text) => {
      if (text === bad?.text) throw new Error('openrouter.refused')
      return good(text)
    }
    await finish(v, aimAt('rasho'))
    const rows = await v.table.under('s/rasho/')
    expect(rows.some((r) => r.key === bad?.key)).toBe(false)
    expect(rows.length).toBe(book('rasho').sentences.length - 1)
  })
  test('每一句都坏，说没做成，不说做好了', async () => {
    const v = quick()
    v.service.answer = async () => tone(0.01)
    await expect(finish(v, aimAt('rasho'))).rejects.toThrow('speech.bad')
    // 每句只自动再试一次
    expect(v.asked).toHaveLength(((await planSpeech(aimAt('rasho'), v.table, PRICE))?.total ?? 0) * 2)
  })
  test('整章重新念：做好一句换一句，中断以后不会把新的再念一遍', async () => {
    const v = quick()
    await finish(v, aimAt('rasho'))
    const first = v.asked.length
    const aim = aimAt('rasho', { since: 1000 })
    let time = 1000
    const later = () => v.reopen({ now: () => ++time })
    const it = await openChapter(speechJob(aim), toolsOf(v, later()))
    await it?.step()
    it?.close()
    // 还没有换的，原来的照样能听
    expect(await v.table.under('s/rasho/')).toHaveLength(book('rasho').sentences.length)
    await finish(v, aim, later())
    expect(v.asked).toHaveLength(first * 2)
    expect((await v.table.under('s/rasho/')).filter((r) => r.file).every((r) => r.madeAt > 1000)).toBe(true)
  })
  test('改过一句以后，只差那一句', async () => {
    const v = quick()
    await finish(v, aimAt('ginga'))
    const s = book('ginga').sentences[1]
    if (!s) throw new Error('没有这一句')
    const undo = run(editSentence({ bookId: 'ginga', sentenceId: s.id, texts: ['改过的一句です。'], translations: [''], structure: '', words: [] }))
    expect(await planSpeech(aimAt('ginga'), v.table, PRICE)).toMatchObject({ left: 1 })
    const said = v.asked.length
    await finish(v, aimAt('ginga'), v.reopen())
    expect(v.texts().slice(said)).toEqual(['改过的一句です。'])
    undo()
  })
})

test('没有网就停着，说清楚；有网了接着做；移除了书就不再做', async () => {
  const v = quick()
  registerSpeech(toolsOf(v))
  await queue.start()
  const good = v.service.answer
  let offline = true
  v.service.answer = async (text) => {
    if (offline && v.asked.length > 2) throw new Error('offline')
    return good(text)
  }
  const aim = aimAt('neko')
  const plan = await planSpeech(aim, v.table, PRICE)
  if (!plan) throw new Error('读不出这一章')
  const job = () => queue.jobs.getState()[speechJob(aim)]
  void startSpeech(aim, plan)
  await vi.waitFor(() => expect(job()?.error).toBe('offline'), { timeout: 9000 })
  expect(job()?.state).toBe('paused')
  offline = false
  queue.recovered('offline')
  await vi.waitFor(() => expect(job()?.state).toBe('done'), { timeout: 9000 })
  expect(job()?.cost).toBeGreaterThan(0)
  expect(await planSpeech(aim, v.table, PRICE)).toMatchObject({ left: 0 })

  const undo = run(removeBook({ bookId: 'neko' }))
  const again = await openChapter(speechJob(aimAt('neko', { voice: 'Puck' })), toolsOf(v))
  expect((await again?.step()) ?? null).toBeNull()
  undo()
}, 20_000)
