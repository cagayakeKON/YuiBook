import 'fake-indexeddb/auto'
import { makeEpub } from '@yuibook/importer/testing'
import { testDictionary } from '@yuibook/languages/testing'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { contentStore, dataStore, getData, jobTable, removeBook, run, SPACE, setAudio, setProgress, timingOf } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { diagnostics } from '../../diagnostics.ts'
import * as platform from '../../platform/index.ts'
import { shelve } from '../../testing/book.ts'
import { narrate, waveOf } from '../../testing/narrate.ts'
import { readSample } from '../../testing/shelf.ts'
import type { Recognized } from '../deepgram/index.ts'
import { getHandoff } from '../native/index.ts'
import type { Answer, Question } from '../openrouter/decide.ts'
import { queue } from '../queue/index.ts'
import { createDesk } from '../text/desk.ts'
import { importBook, registerImport } from '../text/importing.ts'
import { alignable, alignJob, piecesOf, planAlign, registerAlign, secondOf, startAlign, type Tools } from './aligning.ts'
import { createEar } from './ear.ts'
import type { HeardWord } from './locate.ts'
import { attachRecording, cleanRecordings } from './recording.ts'

const BOOK = 'long'
const desk = () => ({ ...createDesk(async () => testDictionary()), close: () => undefined })
const book = () => {
  const b = getData().library.book(BOOK)
  if (!b) throw new Error('没有这本书')
  return b
}
/** 录音里真的念了什么 */
let spoken: { words: HeardWord[]; starts: number[]; end: number }
/** 发出去过的 */
let heard: number[] = []
let asked: Question[] = []
let recognize: (from: number) => Promise<void>
let decide: (q: Question) => Promise<Answer>
let hasKey = true
const RATE = 100
const tools: Partial<Omit<Tools, 'openEar'>> = {
  openSound: async () => ({ cut: async (from, to) => ({ sound: new Blob([`${from} ${to}`]), at: from, next: to }) }),
  wave: async (sound) => {
    const [from = 0, to = 0] = (await sound.text()).split(' ').map(Number)
    const inside = spoken.words.filter((w) => w.to > from && w.from < to).map((w) => ({ ...w, from: Math.max(0, w.from - from), to: w.to - from }))
    return { samples: waveOf(inside, to - from, RATE), rate: RATE }
  },
  recognize: async (sound): Promise<Recognized[]> => {
    const [from = 0, to = 0] = (await sound.text()).split(' ').map(Number)
    heard.push(from)
    await recognize(from)
    return spoken.words.filter((w) => w.from >= from && w.to <= to).map((w) => ({ word: w.word, from: w.from - from, to: w.to - from }))
  },
  canAsk: async () => hasKey,
  decide: (q) => {
    asked.push(q)
    return decide(q)
  },
  stayAwake: () => () => undefined,
  parallel: 4,
}
const job = () => queue.jobs.getState()[alignJob(BOOK)]
const starts = () => book().recording?.starts ?? []
/** 每句真的从哪里开始，和算出来的差多少 */
const worst = () => Math.max(...starts().map((s, i) => Math.abs(s - (spoken.starts[i] ?? 0))))
const files = async (kind: string) => (await contentStore.list(`books/${BOOK}/${kind}/`)).length

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
  registerImport(desk)
  registerAlign(() => ({ ...createEar(contentStore.loadText, async () => testDictionary()), close: () => undefined }), tools)
  await queue.start()
  const { books } = getData().library
  const ja = books.filter((b) => b.lang.code === 'ja').slice(0, 4)
  const bytes = makeEpub({
    title: '四つの話',
    author: '',
    nav: ja.map((b, i) => [b.title, `p${i + 1}.xhtml`]),
    pages: ja.map((b) => b.sentences.map((s) => `<p>${s?.text}</p>`).join('')),
  })
  const open = desk()
  await open.open(bytes)
  const { finished } = await importBook({ id: BOOK, file: new Blob([bytes]), title: '四つの話', author: '', lang: 'ja', cover: { kind: 'title', image: '' }, look: { seed: ['#5a55a8', 36, 73], shape: 'flower' } }, open)
  await finished
})
beforeEach(async () => {
  queue.drop(alignJob(BOOK))
  run(setAudio({ bookId: BOOK, audio: null }))
  await cleanRecordings()
  heard = []
  asked = []
  hasKey = true
  recognize = async () => undefined
  decide = async () => ({ choice: 'here', cost: 0.001 })
  // 念得很慢，这样一章有好几段
  const texts = (await contentStore.loadText(book().record, book().record.chapters)).flatMap((p) => p.sentences.map((s) => s.text))
  spoken = narrate(texts, { letter: 2, gap: 2 })
  await attachRecording({ book: book(), sound: { file: Object.assign(new Blob(['x']), { name: 'slow.m4b' }), duration: spoken.end + 3 }, lyrics: null })
})

test('先说清楚要识别多久、花多少', async () => {
  expect(alignable(book())).toBe(true)
  const plan = await planAlign(book(), { checkSound: async () => true, parallel: 4 })
  expect(plan).toMatchObject({ problem: null, seconds: spoken.end + 3 })
  expect(plan.dollars).toBeCloseTo(((spoken.end + 3) / 3600) * 0.26)
  expect((await planAlign(book(), { checkSound: async () => false, parallel: 4 })).problem).toBe('format')
})
test('引擎异常 已缓存识别文件损坏时停下且不产生识别费用', async () => {
  const file = book().recording?.audio.file.replace('audio/', '')
  await contentStore.put(`books/${BOOK}/heard/${file}/0001.json`, { version: 999 })
  await startAlign(BOOK)
  expect(heard).toHaveLength(0)
  expect(job()).toMatchObject({ state: 'failed', error: 'storage.cache' })
})
test('从头做到尾：每一句都有准的时间，记下花了多少，重新打开也还在', async () => {
  await startAlign(BOOK)
  expect(job()).toMatchObject({ state: 'done', error: null })
  expect(job()?.cost).toBeCloseTo(((spoken.end + 3) / 3600) * 0.26, 3)
  const { recording } = book()
  expect(recording && timingOf(recording.audio)).toBe('align')
  expect(recording?.rough.some(Boolean)).toBe(false)
  expect(recording?.timed.every(Boolean)).toBe(true)
  expect(worst()).toBeLessThan(0.4)
  expect(new Set(heard).size).toBe(piecesOf(spoken.end + 3).length)
  const again = await contentStore.load(book().record)
  expect(again.timing[recording?.audio.id ?? '']).toEqual(getData().content.get(BOOK)?.timing[recording?.audio.id ?? ''])
  expect(alignable(book())).toBe(false)
})
describe('做到一半', () => {
  test('书架记录没有写入时不会发出付费识别请求，也不自动重试', async () => {
    const check = vi.spyOn(dataStore, 'confirmed').mockRejectedValue(new Error('storage.unsaved'))
    try {
      await startAlign(BOOK)
      expect(job()).toMatchObject({ state: 'failed', error: 'storage.unsaved' })
      expect(check).toHaveBeenCalledOnce()
      expect(heard).toHaveLength(0)
      expect(asked).toHaveLength(0)
    } finally {
      check.mockRestore()
    }
  })
  test('录音时间标记没有写入就不能说做完，补存后重试不再付费', async () => {
    const confirm = dataStore.confirmed.bind(dataStore)
    const check = vi.spyOn(dataStore, 'confirmed').mockImplementation(async () => {
      await confirm()
      if (book().record.audio?.timing === 'align') throw new Error('storage.unsaved')
    })
    try {
      await startAlign(BOOK)
      expect(job()).toMatchObject({ state: 'failed', error: 'storage.unsaved' })
      const counts = [heard.length, asked.length]
      expect(heard.length).toBeGreaterThan(0)
      await startAlign(BOOK)
      expect(job()).toMatchObject({ state: 'failed', error: 'storage.unsaved' })
      check.mockRestore()
      await dataStore.retrySave()
      await startAlign(BOOK)
      expect(job()?.state).toBe('done')
      expect([heard.length, asked.length]).toEqual(counts)
    } finally {
      check.mockRestore()
    }
  })
  test('正在读的那一章先做好，别的章夹在中间重新估计，时间不会倒退', async () => {
    const { chapters } = book()
    const third = chapters[2]
    if (!third) throw new Error('应该有四章')
    run(setProgress({ bookId: BOOK, sentenceId: book().ids[third.from] ?? '' }))
    let seen: readonly boolean[] | undefined
    recognize = async () => {
      const { rough } = book().recording ?? {}
      if (!seen && rough?.includes(false)) {
        seen = rough
        expect(rough[2]).toBe(false)
        expect(starts()).toEqual([...starts()].sort((a, b) => a - b))
        expect(Math.abs((starts()[third.from] ?? 0) - (spoken.starts[third.from] ?? 0))).toBeLessThan(0.4)
      }
    }
    await startAlign(BOOK)
    expect(seen).toBeDefined()
    expect(job()?.state).toBe('done')
    run(setProgress({ bookId: BOOK, sentenceId: book().ids[0] ?? '' }))
  })
  test('没有网就停下，识别过的不再识别，结果和一口气做完的一样', async () => {
    await startAlign(BOOK)
    const straight = starts()
    const total = new Set(heard).size
    run(setAudio({ bookId: BOOK, audio: null }))
    await cleanRecordings()
    expect(await files('heard')).toBe(0)
    await attachRecording({ book: book(), sound: { file: Object.assign(new Blob(['x']), { name: 'slow.m4b' }), duration: spoken.end + 3 }, lyrics: null })

    heard = []
    recognize = async () => {
      if (heard.length > 4) throw new Error('offline')
    }
    await startAlign(BOOK)
    expect(job()).toMatchObject({ state: 'paused', error: 'offline' })
    await vi.waitFor(async () => expect(await files('heard')).toBe(4))
    expect(job()?.activity?.alignment?.heard).toBe(4)
    heard = []
    recognize = async () => undefined
    expect((await planAlign(book(), { checkSound: async () => true, parallel: 4 })).seconds).toBeLessThan(spoken.end - 1000)
    await startAlign(BOOK)
    expect(job()?.state).toBe('done')
    expect(heard).toHaveLength(total - 4)
    expect(starts()).toEqual(straight)
  })
  test('移除录音就不做了，撤销回来接着做', async () => {
    let undo = () => undefined as undefined
    recognize = async () => {
      if (heard.length === 3) undo = run(setAudio({ bookId: BOOK, audio: null })) as typeof undo
    }
    await startAlign(BOOK)
    expect(job()).toBeUndefined()
    undo()
    await vi.waitFor(() => expect(job()?.state).toBe('done'), 10_000)
    expect(worst()).toBeLessThan(0.4)
  })
})
describe('本机没把握的句子', () => {
  test.each(['pause', 'cancel'] as const)('第一批判断发出后 %s，收好已付费的回答，不再发下一批', async (action) => {
    const id = `many-${action}`
    const jobId = alignJob(id)
    // 一句读对、下一句有一半读错。用不同的开头区分每句话。
    const lines = [...'あかさたなはまやらわいきしちにひみりうくすつぬふむゆるえけせてねのほもよろ'].map((c) => `${c}はあしたのあさにひとりでがっこうにいきます${c}`)
    await shelve(id, [lines])
    const target = getData().library.book(id)
    if (!target) throw new Error('没有这本书')
    spoken = narrate(lines.map((line, n) => (n % 2 ? line.replace(/(.)./g, '$1ぬ') : line)))
    await attachRecording({ book: target, sound: { file: new File(['x'], 'many.mp3'), duration: spoken.end + 3 }, lyrics: null })
    decide = async () => {
      if (asked.length === 8) queue[action](jobId)
      return { choice: 'here', cost: 0.001 }
    }

    await startAlign(id, true)
    expect(asked).toHaveLength(8)
    expect(await contentStore.list(`books/${id}/asked/`)).toHaveLength(8)
    expect(queue.jobs.getState()[jobId]?.state).toBe(action === 'pause' ? 'paused' : undefined)
    expect(getData().library.book(id)?.recording?.audio.timing).toBe('estimate')

    await startAlign(id, true)
    expect(asked.length).toBeGreaterThan(8)
    expect(new Set(asked.map((q) => q.state.target)).size).toBe(asked.length)
    expect(queue.jobs.getState()[jobId]?.state).toBe('done')
  })
  /** 把一句短的念成别的，两边都不像 */
  const garble = () => {
    const { ids, sentences } = book()
    const n = ids.findIndex((_, i) => i > 3 && (sentences[i]?.text.length ?? 0) > 20)
    const [from, to] = [spoken.starts[n] ?? 0, spoken.starts[n + 1] ?? 0]
    let k = 0
    spoken.words = spoken.words.map((w) => (w.from >= from && w.to <= to && k++ % 2 ? { ...w, word: 'ぬ' } : w))
    return n
  }
  test.each(['heard', 'asked'])('%s 存不下来，停下保留所有已付费结果，补存和继续都不重问', async (kind) => {
    diagnostics.open('')
    garble()
    const put = contentStore.put.bind(contentStore)
    const broken = vi.spyOn(contentStore, 'put').mockImplementation(async (path, value) => {
      if (path.includes(`/${kind}/`)) throw new DOMException('full', 'QuotaExceededError')
      return put(path, value)
    })
    try {
      await startAlign(BOOK, true)
      expect(job()?.state).toBe('failed')
      if (kind === 'heard') expect(heard.length).toBeLessThanOrEqual(3)
      else expect(asked).toHaveLength(1)
      const counts = [heard.length, asked.length]
      const retry = diagnostics.notices.getState().find((n) => n.code === 'storage.paid')?.retry
      expect(retry).toBeTypeOf('function')
      broken.mockRestore()
      await retry?.()
      expect([heard.length, asked.length]).toEqual(counts)
      expect(await files(kind)).toBe(kind === 'heard' ? heard.length : asked.length)
      await startAlign(BOOK, true)
      expect(job()?.state).toBe('done')
      expect(asked).toHaveLength(1)
      expect(new Set(heard).size).toBe(heard.length)
    } finally {
      broken.mockRestore()
    }
  })
  test('即使已有两把密钥，默认只识别录音，不把正文发给判断模型', async () => {
    const n = garble()
    hasKey = true
    await startAlign(BOOK)
    expect(job()).toMatchObject({ state: 'done', alignAssist: false })
    expect(asked).toHaveLength(0)
    expect(book().recording?.timed[n]).toBe(false)
  })
  test('旧任务没有辅助判断标记，恢复时即使已有密钥也不补发正文', async () => {
    garble()
    hasKey = true
    await queue.add({ id: alignJob(BOOK), kind: 'align', bookId: BOOK, done: 0, total: 1 })
    expect(job()?.state).toBe('done')
    expect(asked).toHaveLength(0)
  })
  test('重开任务时录音已经更换，旧授权不能发出新请求', async () => {
    await queue.add({ id: alignJob(BOOK), kind: 'align', bookId: BOOK, done: 0, total: 1, alignAssist: true, alignAudioId: 'previous' })
    expect(heard).toHaveLength(0)
    expect(asked).toHaveLength(0)
  })
  test('问决策模型，说是就用', async () => {
    const n = garble()
    await startAlign(BOOK, true)
    expect(job()?.state).toBe('done')
    expect(job()?.alignAssist).toBe(true)
    expect(asked).toHaveLength(1)
    expect(asked[0]?.state).toMatchObject({ language: 'Japanese', target: book().sentences[n]?.text ?? expect.any(String) })
    expect(book().recording?.timed[n]).toBe(true)
    expect(await files('asked')).toBe(1)
  })
  test('说不准就不给时间，不硬配', async () => {
    const n = garble()
    decide = async () => ({ choice: 'unsure', cost: 0 })
    await startAlign(BOOK, true)
    expect(book().recording?.timed[n]).toBe(false)
    expect(book().recording?.timed.filter((t) => !t)).toHaveLength(1)
  })
  test('没有那把密钥也能对齐，只是这几句没有时间', async () => {
    const n = garble()
    hasKey = false
    await startAlign(BOOK, true)
    expect(job()?.state).toBe('done')
    expect(asked).toHaveLength(0)
    expect(book().recording?.timed[n]).toBe(false)
  })
  test('对方不接受请求：别的都做好，最后才说没做完', async () => {
    garble()
    decide = async () => Promise.reject(new Error('openrouter.refused'))
    await startAlign(BOOK, true)
    expect(job()).toMatchObject({ state: 'failed', error: 'openrouter.refused' })
    expect(book().recording?.rough.some(Boolean)).toBe(false)
  })
})
test('不是这本书的录音：识别了一小部分就停下，不再花钱', async () => {
  const lines = Array.from({ length: 400 }, (_, i) => `次の番組は天気と交通と株価の第${i}回です`)
  spoken = narrate(lines, { letter: 1, gap: 1 })
  await attachRecording({ book: book(), sound: { file: Object.assign(new Blob(['y']), { name: 'other.m4b' }), duration: spoken.end }, lyrics: null })
  await startAlign(BOOK)
  expect(job()).toMatchObject({ state: 'failed', error: 'align.nothing' })
  expect(heard.length).toBeLessThanOrEqual(10)
  expect(piecesOf(spoken.end).length).toBeGreaterThan(15)
})
test('分成几段：最后剩一点点就并进前一段', () => {
  expect(piecesOf(40)).toEqual([{ from: 0, to: 40 }])
  expect(piecesOf(350)).toEqual([{ from: 0, to: 350 }])
  expect(piecesOf(700).map((p) => p.to)).toEqual([300, 600, 700])
  expect(piecesOf(640).map((p) => p.to)).toEqual([300, 640])
})
test('知道了几句的时间，别的句子猜得更准', () => {
  const before = [0, 10, 20, 30, 40]
  expect(secondOf(2, before, 100, new Map())).toBe(50)
  expect(
    secondOf(
      2,
      before,
      100,
      new Map([
        [1, 40],
        [3, 60],
      ]),
    ),
  ).toBe(50)
  expect(secondOf(3, before, 100, new Map([[2, 80]]))).toBe(90)
})

test('安卓同一批识别从暂存、并发上传、等结果到手动恢复，完成后才核对正文和清理', async () => {
  const native = platform.nativeAiQueue
  const stages = new Set<string>()
  const chunks = new Map<string, Blob>()
  const results = new Map<string, string>()
  const off = queue.jobs.subscribe(() => stages.add(job()?.activity?.stage ?? ''))
  const total = piecesOf(spoken.end + 3).length
  expect(total).toBeGreaterThan(2)
  let current: platform.NativeAiBatchStatus = { exists: false }
  let emit: ((ev: platform.NativeAiQueueEvent) => void) | undefined
  const event = (change: Partial<platform.NativeAiQueueEvent>) => {
    const ev: platform.NativeAiQueueEvent = { jobId: current.jobId ?? '', bookId: BOOK, space: SPACE, kind: 'align', state: 'running', done: 1, failed: 0, total, reason: '', ...change }
    if (ev.space === SPACE) current = { ...current, ...ev, status: ev.state }
    emit?.(ev)
  }
  try {
    vi.spyOn(platform, 'hasNativeAiQueue').mockReturnValue(true)
    const stage = vi.spyOn(native, 'stageBodyBlob').mockImplementation(async (_, handle, blob) => {
      chunks.set(handle, blob)
      return { handle, sizeBytes: blob.size }
    })
    const enqueue = vi.spyOn(native, 'enqueueBatch').mockImplementation(async (req) => {
      current = { exists: true, jobId: req.jobId, space: SPACE, status: 'running', total, done: 0, inputDigest: req.inputDigest }
      for (const it of req.items) {
        const [from = 0, to = 0] = ((await chunks.get(it.stagedBodyHandle ?? '')?.text()) ?? '').split(' ').map(Number)
        const words = spoken.words.filter((w) => w.from >= from && w.to <= to).map((w) => ({ word: w.word, start: w.from - from, end: w.to - from }))
        results.set(it.itemId, JSON.stringify({ results: { channels: [{ alternatives: [{ words }] }] } }))
      }
      return { ok: true, jobId: req.jobId, total }
    })
    vi.spyOn(native, 'getStatus').mockImplementation(async () => current)
    vi.spyOn(native, 'onEvent').mockImplementation((fn) => {
      emit = fn
      return () => {
        emit = undefined
      }
    })
    vi.spyOn(native, 'listJobs').mockImplementation(async () => [{ jobId: current.jobId ?? '', bookId: BOOK, kind: 'align', space: SPACE, status: current.status ?? 'pending', total, done: current.done ?? 0, failed: 0, errorReason: '', inputDigest: current.inputDigest }])
    vi.spyOn(native, 'readResult').mockImplementation(async (_, itemId) => ({ ready: true, text: results.get(itemId) }))
    const resume = vi.spyOn(native, 'resume').mockImplementation(async () => {
      current.status = 'running'
    })
    const ack = vi.spyOn(native, 'ack').mockResolvedValue(true)
    const first = startAlign(BOOK)
    await vi.waitFor(() => expect(emit).toBeDefined())
    event({ sending: 1, waiting: 2 })
    expect(job()?.activity).toMatchObject({ stage: 'recognize', sending: 1, waiting: 2, alignment: { heard: 1, pieces: total } })
    event({ space: 'other', done: total, state: 'done' })
    expect(job()?.done).toBe(1)
    event({ state: 'waiting_network' })
    expect(job()?.activity?.stage).toBe('network')
    event({ retryAt: Date.now() + 2000 })
    expect(job()?.activity?.stage).toBe('retry')
    event({ state: 'paused_user' })
    await first
    expect(job()?.state).toBe('paused')
    expect(emit).toBeUndefined()
    expect(resume).not.toHaveBeenCalled()
    expect((await jobTable.all()).find((j) => j.id === alignJob(BOOK))?.activity?.alignment?.heard).toBe(1)
    const restored: number[] = []
    const stop = queue.jobs.subscribe(() => restored.push(job()?.activity?.alignment?.heard ?? 0))
    queue.resume(alignJob(BOOK))
    await vi.waitFor(() => expect(emit).toBeDefined())
    stop()
    expect(Math.min(...restored)).toBe(1)
    expect(resume).toHaveBeenCalledOnce()
    expect(stage).toHaveBeenCalledTimes(total)
    expect(enqueue).toHaveBeenCalledOnce()
    event({ done: total, state: 'done' })
    expect(job()?.state).toBe('running')
    await vi.waitFor(() => expect(job()?.state).toBe('done'), 5000)
    for (const name of ['stage', 'recognize', 'receive', 'match', 'review', 'save']) expect(stages.has(name)).toBe(true)
    expect(heard).toEqual([])
    expect(await files('heard')).toBe(total)
    expect(ack).toHaveBeenCalledOnce()
    expect(await getHandoff(current.jobId ?? '')).toBeUndefined()
    expect(emit).toBeUndefined()
    expect(job()?.activity).toBeUndefined()
  } finally {
    off()
    vi.restoreAllMocks()
  }
})

test('移除了这本书，任务也没有了', async () => {
  recognize = async () => {
    if (heard.length === 2) run(removeBook({ bookId: BOOK }))
  }
  await startAlign(BOOK)
  expect(job()).toBeUndefined()
})
