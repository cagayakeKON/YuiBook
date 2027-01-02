import 'fake-indexeddb/auto'
import { tokenHashOf } from '@yuibook/shared'
import { describe, expect, test, vi } from 'vitest'
import { closeNativeHandoffDb, createLedger, createSoundTable, type ExplainRow, HANDOFF_SCHEMA_VERSION, jobTable, SPACE } from '../../data/index.ts'
import * as platform from '../../platform/index.ts'
import { jobIn } from '../explain/near.ts'
import { buildOpenRouterChatBody, buildOpenRouterSpeechBody, consumeAiBatchResult, deleteHandoff, digestStrings, getHandoff, type NativeHandoffRecord, recoverNativeBackground, saveHandoff, toSerializableExplainItem } from './index.ts'

test('冷启动清理已在通知栏取消的下载，不重新排队', async () => {
  const id = 'download/book'
  const jobId = 'transfer-1'
  try {
    await jobTable.put({ id, bookId: 'book', kind: 'download', state: 'running', done: 4, total: 8, cost: 0, error: null, order: 1 })
    await saveHandoff({ schemaVersion: HANDOFF_SCHEMA_VERSION, businessJobId: id, nativeJobId: jobId, kind: 'download', phase: 'submitted', space: SPACE, accountId: '', server: '', bookId: 'book', inputDigest: 'download', consumedItems: [], itemStates: {}, updatedAt: 1 })
    vi.spyOn(platform, 'hasNativeTransfer').mockReturnValue(true)
    vi.spyOn(platform.nativeTransfer, 'listUnacked').mockResolvedValue([{ jobId, space: SPACE, bookId: 'book', direction: 'download', inputDigest: 'download', status: 'cancelled', doneBytes: 4, totalBytes: 8, errorCode: '', seq: 1 }])
    const ack = vi.spyOn(platform.nativeTransfer, 'ack').mockResolvedValue(true)
    await recoverNativeBackground()
    expect(ack).toHaveBeenCalledOnce()
    expect(await getHandoff(jobId)).toBeUndefined()
    expect((await jobTable.all()).find((j) => j.id === id)).toBeUndefined()
  } finally {
    await jobTable.remove(id)
    await deleteHandoff(jobId)
    vi.restoreAllMocks()
  }
})

test('冷启动同步通知栏的暂停、已返回段数和取消，旧录音的事件不动新任务', async () => {
  const id = 'align/book'
  const jobId = 'batch-1'
  const row = { id, bookId: 'book', kind: 'align', alignAudioId: 'track', state: 'running', done: 1, total: 93, cost: 0, error: null, order: 1, activity: { stage: 'recognize', alignment: { heard: 1, pieces: 90, written: 0, chapters: 3 } } } as const
  const snapshot = { jobId, bookId: 'book', kind: 'align', space: SPACE, total: 89, done: 5, failed: 0, errorReason: '', inputDigest: 'same' }
  try {
    await jobTable.put(row)
    await saveHandoff({
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      businessJobId: id,
      nativeJobId: jobId,
      kind: 'align',
      phase: 'submitted',
      space: SPACE,
      accountId: '',
      server: '',
      bookId: 'book',
      inputDigest: 'same',
      consumedItems: [],
      itemStates: {},
      updatedAt: 1,
      alignItems: [{ itemId: 'piece_1', index: 1, from: 300, to: 600, at: 297, folder: 'test', path: 'test/2.json', model: 'm', stagedHandle: 'align_book_track_1' }],
    })
    vi.spyOn(platform, 'hasNativeAiQueue').mockReturnValue(true)
    const list = vi.spyOn(platform.nativeAiQueue, 'listJobs').mockResolvedValue([{ ...snapshot, status: 'paused_user' }])
    const resume = vi.spyOn(platform.nativeAiQueue, 'resume')
    await recoverNativeBackground()
    expect((await jobTable.all()).find((j) => j.id === id)).toMatchObject({ state: 'paused', done: 6, activity: { alignment: { heard: 6 } } })
    expect(resume).not.toHaveBeenCalled()
    await jobTable.put({ ...row, alignAudioId: 'replacement' })
    await recoverNativeBackground()
    expect((await jobTable.all()).find((j) => j.id === id)?.state).toBe('running')
    await jobTable.put(row)
    list.mockResolvedValue([{ ...snapshot, status: 'cancelled' }])
    vi.spyOn(platform.nativeAiQueue, 'readResult').mockResolvedValue(null)
    const ack = vi.spyOn(platform.nativeAiQueue, 'ack').mockResolvedValue(true)
    await recoverNativeBackground()
    expect((await jobTable.all()).find((j) => j.id === id)).toBeUndefined()
    expect(ack).toHaveBeenCalledOnce()
  } finally {
    await jobTable.remove(id)
    await deleteHandoff(jobId)
    vi.restoreAllMocks()
  }
})

describe('P0-1/P0-3/P1-3/P1-5/P1-6 Android 原生协调器真实持久化与幂等测试', () => {
  test('P0-1: jobIn 包含 keyOf 函数，经白名单转纯对象写真实 IndexedDB 后关闭重开不报 DataCloneError', async () => {
    const words = [{ at: [0, 3] as [number, number], lemma: 'こんな', pos: 'DET' as const }]
    const fakeSentence = { id: 'c001-0001', index: 0, text: 'こんな夢を見た。', words, marks: [{ at: [3, 4], type: 'ruby', value: 'ゆめ' }], tokenHash: tokenHashOf(words), explained: 'no' } as unknown as Parameters<typeof jobIn>[1][number]
    const fakeBook = {
      id: 'book-yume',
      title: '夢十夜',
      author: '夏目漱石',
      lang: { code: 'ja' },
      record: { explainLang: 'zh-Hans' },
      sentences: [fakeSentence],
    } as unknown as Parameters<typeof jobIn>[0]

    const runtimeJob = jobIn(fakeBook, [fakeSentence], [{ text: '夏目', translation: '夏目' }])
    expect(typeof runtimeJob.keyOf).toBe('function')

    const item = toSerializableExplainItem('batch_0', runtimeJob, [runtimeJob.keyOf(fakeSentence)], 'google/gemini-2.5-flash', 'flex')
    expect(item.lines[0]?.ruby).toEqual([[3, 4]])
    const rec: NativeHandoffRecord = {
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      nativeJobId: 'explain_idb_roundtrip',
      businessJobId: 'explain/book-yume/c001/zh-Hans/flex/0',
      kind: 'explain',
      phase: 'submitted',
      space: '',
      accountId: '',
      server: '',
      bookId: 'book-yume',
      inputDigest: digestStrings(['explain', 'book-yume']),
      explainItems: [item],
      consumedItems: [],
      itemStates: {},
      updatedAt: Date.now(),
    }

    // 真实写入 IndexedDB -> 关闭连接 -> 重新打开读取
    await saveHandoff(rec)
    closeNativeHandoffDb()
    const reloaded = await getHandoff('explain_idb_roundtrip')
    expect(reloaded).toBeDefined()
    if (!reloaded) throw new Error('expected reloaded handoff')
    expect(reloaded.schemaVersion).toBe(HANDOFF_SCHEMA_VERSION)
    expect(reloaded.explainItems?.[0]?.keys).toEqual(item.keys)
    expect('keyOf' in (reloaded.explainItems?.[0] ?? {})).toBe(false)

    // 消费真实 JSON 响应并核对落盘
    const savedRows: ExplainRow[] = []
    const realLedger = createLedger(`yuibook-usage-p01-${Date.now()}`)
    const chatJson = JSON.stringify({
      id: 'gen-1',
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              sentences: [{ id: 1, translation: '做了这样一个梦。', structure: '主谓宾', words: [{ n: 1, m: '这样的' }], phrases: [], grammar: [] }],
            }),
          },
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.002 },
    })

    const res = await consumeAiBatchResult({ jobId: rec.nativeJobId, status: 'done', errorReason: '', space: '', inputDigest: rec.inputDigest }, reloaded, {
      space: '',
      readResult: async () => ({ ready: true, text: chatJson }),
      ack: async () => true,
      saveHandoff,
      deleteHandoff,
      putExplains: async (rows) => {
        savedRows.push(...rows)
      },
      putAlignPack: async () => undefined,
      putSingleSound: async () => undefined,
      putChapterSound: async () => undefined,
      addUsage: (w, s, d) => realLedger.add(w, s, undefined, d),
    })
    expect(res.consumed).toBe(1)
    expect(res.acked).toBe(true)
    expect(savedRows).toHaveLength(1)
    expect(savedRows[0]).toMatchObject({ key: runtimeJob.keyOf(fakeSentence), tokenHash: fakeSentence.tokenHash })
    expect(savedRows[0]?.translation).toBe('做了这样一个梦。')
  })

  test('P0-3: 朗读批次部分失败（1成功 + 1可重试缺失）保留已付费成功项且绝不提前 ack', async () => {
    const handoff: NativeHandoffRecord = {
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      nativeJobId: 'speech_partial_1',
      businessJobId: 'speech/book1/c001/v1/0',
      kind: 'speech',
      phase: 'submitted',
      space: 's1',
      accountId: 'a1',
      server: '',
      bookId: 'book1',
      chapterId: 'c001',
      voice: 'v1',
      inputDigest: digestStrings(['speech', 'book1']),
      speechItems: [
        { itemId: 's_0', key: 's/book1/v1/c001-0001', lang: 'ja', sentenceId: 'c001-0001', text: '一', voice: 'v1', style: 'calm', model: 'google/gemini-2.5-flash', seconds: 1.5, responseFormat: 'wav' },
        { itemId: 's_1', key: 's/book1/v1/c001-0002', lang: 'ja', sentenceId: 'c001-0002', text: '二', voice: 'v1', style: 'calm', model: 'google/gemini-2.5-flash', seconds: 1.5, responseFormat: 'wav' },
      ],
      consumedItems: [],
      itemStates: {},
      updatedAt: 1000,
    }
    const savedSingle: string[] = []
    const ack = vi.fn(async () => true)
    const realLedger = createLedger(`yuibook-usage-p03-${Date.now()}`)

    const res = await consumeAiBatchResult({ jobId: handoff.nativeJobId, status: 'failed', errorReason: 'partial', space: 's1', inputDigest: handoff.inputDigest }, handoff, {
      space: 's1',
      readResult: async (_j, itemId) => (itemId === 's_0' ? { ready: true, base64: btoa('RIFF....WAVE') } : { ready: false }),
      ack,
      saveHandoff: async () => undefined,
      deleteHandoff: async () => undefined,
      putExplains: async () => undefined,
      putAlignPack: async () => undefined,
      putSingleSound: async (row) => {
        savedSingle.push(row.key)
      },
      putChapterSound: async () => undefined,
      addUsage: (w, s, d) => realLedger.add(w, s, undefined, d),
    })
    expect(savedSingle).toEqual(['s/book1/v1/c001-0001'])
    expect(res.consumed).toBe(1)
    expect(res.retryableItems).toBe(1)
    expect(res.allSettled).toBe(false)
    expect(res.acked).toBe(false)
    expect(ack).not.toHaveBeenCalled()
  })

  test('P1-3: 入账后、写 handoff 前崩溃重放，真实 Usage 事务去重不重复累计用量', async () => {
    const dbName = `yuibook-usage-dedup-${Date.now()}`
    const realLedger = createLedger(dbName)
    const handoff: NativeHandoffRecord = {
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      nativeJobId: 'align_crash_dedup',
      businessJobId: 'align/book1',
      kind: 'align',
      phase: 'submitted',
      space: 's1',
      accountId: 'a1',
      server: '',
      bookId: 'book1',
      inputDigest: digestStrings(['align', 'book1']),
      alignItems: [{ itemId: 'piece_0', index: 0, from: 0, to: 10, at: 0, folder: 'f', path: 'books/book1/heard/a/0001.json', model: 'nova-3' }],
      consumedItems: [],
      itemStates: {},
      updatedAt: 1000,
    }
    const deepgramJson = JSON.stringify({
      metadata: { request_id: 'dg-req-99' },
      results: { channels: [{ alternatives: [{ words: [{ word: 'hello', start: 0.1, end: 0.5 }] }] }] },
    })

    // 第一轮：在 ledger.add 成功之后、saveHandoff 之前模拟崩溃
    let crashSave = true
    await expect(
      consumeAiBatchResult({ jobId: handoff.nativeJobId, status: 'done', errorReason: '', space: 's1', inputDigest: handoff.inputDigest }, handoff, {
        space: 's1',
        readResult: async () => ({ ready: true, text: deepgramJson }),
        ack: async () => true,
        saveHandoff: async () => {
          if (crashSave) throw new Error('crash.before.handoff')
        },
        deleteHandoff: async () => undefined,
        putExplains: async () => undefined,
        putAlignPack: async () => undefined,
        putSingleSound: async () => undefined,
        putChapterSound: async () => undefined,
        addUsage: (w, s, d) => realLedger.add(w, s, undefined, d),
      }),
    ).rejects.toThrow('crash.before.handoff')

    // 第二轮恢复重放（handoff.consumedItems 仍为空）
    crashSave = false
    const res2 = await consumeAiBatchResult(
      { jobId: handoff.nativeJobId, status: 'done', errorReason: '', space: 's1', inputDigest: handoff.inputDigest },
      { ...handoff, consumedItems: [], itemStates: {} },
      {
        space: 's1',
        readResult: async () => ({ ready: true, text: deepgramJson }),
        ack: async () => true,
        saveHandoff: async () => undefined,
        deleteHandoff: async () => undefined,
        putExplains: async () => undefined,
        putAlignPack: async () => undefined,
        putSingleSound: async () => undefined,
        putChapterSound: async () => undefined,
        addUsage: (w, s, d) => realLedger.add(w, s, undefined, d),
      },
    )
    expect(res2.acked).toBe(true)
    const rows = await realLedger.since('2000-01-01')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.requests).toBe(1)
    expect(rows[0]?.seconds).toBe(10)
  })

  test('P1-5: 原生 OpenRouter 请求体与 Web 一致（flex 用 service_tier、带严格 JSON Schema、朗读带 instructions）', () => {
    const batch = {
      lang: 'ja',
      native: 'zh-Hans',
      title: '夢十夜',
      author: '夏目漱石',
      before: [],
      after: [],
      names: [],
      lines: [{ id: 'c001-0001', text: 'こんな夢を見た。', words: [], tokenHash: tokenHashOf([]) }],
    }
    const flexBody = JSON.parse(buildOpenRouterChatBody({ model: 'google/gemini-2.5-flash', batch, pace: 'flex' }))
    expect(flexBody.service_tier).toBe('flex')
    expect(flexBody.provider).toEqual({ data_collection: 'deny', require_parameters: true })
    expect(flexBody.response_format?.type).toBe('json_schema')
    expect(flexBody.response_format?.json_schema?.strict).toBe(true)
    expect(flexBody.response_format.json_schema.schema.properties.sentences.items.properties.syntax.minItems).toBe(1)

    const fastBody = JSON.parse(buildOpenRouterChatBody({ model: 'google/gemini-2.5-flash', batch, pace: 'fast' }))
    expect(fastBody.service_tier).toBeUndefined()

    const speechBody = JSON.parse(buildOpenRouterSpeechBody({ model: 'google/gemini-2.5-flash', voice: 'Kore', text: '夢', style: 'calm' }))
    expect(speechBody.instructions).toBe('calm')
    expect(speechBody.response_format).toBe('wav')
  })

  test('P1-6: soundTable.putChapter 一次写入整章 M4A 文件与批量句子索引并保留 audio/mp4 MIME', async () => {
    const table = createSoundTable(`yuibook-sound-chapter-${Date.now()}`)
    const file = 'books/book1/speech/v1/c001.m4a'
    const payload = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])
    const rows = [
      { key: 's/book1/v1/c001-0001', lang: 'ja', voice: 'v1', model: 'm', text: '一', file, from: 0, to: 1.2, input: 0, output: 0, cost: 0, uses: 0, madeAt: 100 },
      { key: 's/book1/v1/c001-0002', lang: 'ja', voice: 'v1', model: 'm', text: '二', file, from: 1.2, to: 2.5, input: 0, output: 0, cost: 0, uses: 0, madeAt: 100 },
    ]
    await table.putChapter(file, 'audio/mp4', payload, rows)
    const blob = await table.sound(file)
    expect(blob?.type).toBe('audio/mp4')
    expect(blob?.size).toBe(payload.byteLength)
    const indexed = await table.inFile(file)
    expect(indexed).toHaveLength(2)
  })
})
