import 'fake-indexeddb/auto'
import type { BookRecord } from '@yuibook/shared'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import * as data from '../../data/index.ts'
import * as space from '../../data/space.ts'
import * as sync from '../../data/sync/index.ts'
import { type BookInCloud, useCloud, useSync } from '../../data/sync/index.ts'
import * as platform from '../../platform/index.ts'
import * as nativeWork from '../native/index.ts'
import { queue } from '../queue/index.ts'
import { awayOf, registerCloud, startCloudWork, startDownload } from './index.ts'

const MB = 1024 * 1024
const book = (audio: string | null = 'audio/a.m4b') => ({ id: 'rain', record: { audio: audio && { id: 'a', file: audio } } as unknown as BookRecord })
const inCloud = (away: Record<string, number>): BookInCloud => ({ size: 999, away: new Map(Object.entries(away).map(([path, size]) => [`books/rain/${path}`, size])) })

describe('书架上说什么还在云端', () => {
  test('现在用的录音没有下载：说录音，大小把别的也算上', () => {
    expect(awayOf(book(), inCloud({ 'audio/a.m4b': 300 * MB, 'speech/s1.mp3': MB }))).toEqual({ kind: 'audio', bytes: 301 * MB })
  })
  test('都在这台设备上、云端没有这本书：什么都不说', () => {
    expect(awayOf(book(), inCloud({}))).toBeNull()
    expect(awayOf(book(), undefined)).toBeNull()
  })
  test('换掉的旧录音、几句朗读、还没拿来的正文：不说，用到时自己会拿', () => {
    expect(awayOf(book(), inCloud({ 'audio/old.m4b': 300 * MB }))).toBeNull()
    expect(awayOf(book(null), inCloud({ 'speech/s1.mp3': MB, 'text/c001.json': MB }))).toBeNull()
  })
  test('整章的朗读有很多：说朗读', () => {
    expect(awayOf(book(null), inCloud({ 'speech/a.mp3': 3 * MB, 'speech/b.mp3': 3 * MB }))).toEqual({ kind: 'speech', bytes: 6 * MB })
  })
})

describe('自己排队', () => {
  const states = () => Object.fromEntries(Object.values(queue.jobs.getState()).map((j) => [j.id, [j.state, j.error]]))
  beforeEach(async () => {
    registerCloud()
    await queue.start()
    startCloudWork()
  })
  test('安卓上传一本书的多个文件时，首个文件和后续分片共用全书进度', async () => {
    const id = 'upload/parts'
    const seen: number[][] = []
    const off = queue.jobs.subscribe((jobs) => {
      const job = jobs[id]
      if (job?.state === 'running') seen.push([job.done / MB, job.total / MB])
    })
    try {
      vi.spyOn(data, 'getData').mockReturnValue({ library: { book: () => undefined } } as unknown as ReturnType<typeof data.getData>)
      vi.spyOn(platform, 'hasNativeTransfer').mockReturnValue(true)
      vi.spyOn(platform, 'stayAwake').mockReturnValue(() => {})
      vi.spyOn(sync, 'uploadBook').mockReturnValue({ step: async () => null, close: () => {} })
      const file = (path: string, size: number, remaining: number) => ({ path, size: size * MB, remaining: remaining * MB, type: 'audio/mp4', parts: [], epoch: 'e', seq: 0, blob: new Blob(), unsentId: path, unsentMark: 1 })
      vi.spyOn(sync, 'nextNativeUpload')
        .mockResolvedValueOnce(file('first', 9, 509))
        .mockResolvedValueOnce(file('second', 500, 500))
        .mockResolvedValue(null)
      const handoff = vi.spyOn(nativeWork, 'handoffNativeTransfer').mockImplementation(async (job) => ({ state: 'waiting', nativeJobId: job.remotePath }))
      vi.spyOn(nativeWork, 'waitNativeTransfer').mockImplementation(async (path, _running, report) => {
        if (path === 'second') {
          report?.(4 * MB)
          report?.(40 * MB)
        }
        return { status: 'done' } as platform.NativeTransferSummary
      })
      await queue.add({ id, kind: 'upload', bookId: 'parts', done: 0, total: 509 * MB })
      expect(seen).toEqual(
        expect.arrayContaining([
          [9, 509],
          [13, 509],
          [49, 509],
          [509, 509],
        ]),
      )
      expect(seen.every(([, total]) => total === 509)).toBe(true)
      expect(handoff.mock.calls.map(([req]) => [req.progressBase, req.bookBytes])).toEqual([
        [0, 509 * MB],
        [9 * MB, 509 * MB],
      ])
      expect(queue.jobs.getState()[id]).toBeUndefined()
    } finally {
      off()
      vi.restoreAllMocks()
    }
  })
  test('原生上传已暂停时保留队列，自动同步不重启，明确继续时复用原任务', async () => {
    const id = 'upload/paused'
    const nativeJobId = 'paused-1'
    const file = { path: 'books/paused/audio/test', size: 8 * MB, remaining: 8 * MB, type: 'audio/mp4', parts: ['a', 'b'], epoch: 'e', seq: 0, blob: new Blob(), unsentId: 'a', unsentMark: 1 }
    const server = 'https://sync.example.com'
    try {
      vi.spyOn(space, 'serverHere').mockReturnValue(server)
      vi.spyOn(space, 'accountHere').mockReturnValue({ id: 'account', email: 'test@example.com' })
      vi.spyOn(data, 'getData').mockReturnValue({ library: { book: () => undefined } } as unknown as ReturnType<typeof data.getData>)
      vi.spyOn(platform, 'hasNativeTransfer').mockReturnValue(true)
      vi.spyOn(platform, 'stayAwake').mockReturnValue(() => {})
      vi.spyOn(sync, 'uploadBook').mockReturnValue({ step: async () => null, close: () => {} })
      vi.spyOn(sync, 'nextNativeUpload').mockResolvedValueOnce(file).mockResolvedValueOnce(file).mockResolvedValue(null)
      await nativeWork.saveHandoff({
        schemaVersion: nativeWork.HANDOFF_SCHEMA_VERSION,
        nativeJobId,
        businessJobId: id,
        bookId: 'paused',
        kind: 'upload',
        phase: 'submitted',
        accountId: 'account',
        server,
        space: data.SPACE,
        consumedItems: [],
        itemStates: {},
        updatedAt: Date.now(),
        inputDigest: nativeWork.digestStrings(['upload', file.path, file.epoch, '0', String(file.size), ...file.parts]),
      })
      const native = platform.nativeTransfer
      vi.spyOn(native, 'getStatus').mockResolvedValue({ exists: true, status: 'paused', doneBytes: 4 * MB } as platform.NativeTransferSummary)
      const resume = vi.spyOn(native, 'resume').mockResolvedValue()
      const stage = vi.spyOn(native, 'stageUploadBlob')
      vi.spyOn(nativeWork, 'waitNativeTransfer').mockResolvedValue({ status: 'done' } as platform.NativeTransferSummary)
      await queue.add({ id, kind: 'upload', bookId: 'paused', done: 0, total: file.size })
      expect(queue.jobs.getState()[id]).toMatchObject({ state: 'paused', done: 4 * MB, total: 8 * MB })
      useSync.setState({ at: Date.now() })
      expect(resume).not.toHaveBeenCalled()
      queue.resume(id)
      await expect.poll(() => queue.jobs.getState()[id]).toBeUndefined()
      expect(resume).toHaveBeenCalledExactlyOnceWith(nativeJobId, data.SPACE)
      expect(stage).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
      await nativeWork.deleteHandoff(nativeJobId)
    }
  })
  test('有大的录音就自己排上去；没有登录时停下来等，登录好、同步过一遍就接着做', async () => {
    useCloud.setState({ big: new Map([['rain', 300 * MB]]) })
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'] })
    startDownload('snow')
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'], 'download/snow': ['paused', 'cloud.signedOut'] })
    // 自己暂停的不替用户开
    queue.pause('download/snow')
    const seen: string[] = []
    const off = queue.jobs.subscribe((jobs) => {
      for (const j of Object.values(jobs)) if (j.state === 'running') seen.push(j.id)
    })
    useSync.setState({ at: Date.now() })
    await expect.poll(states).toEqual({ 'upload/rain': ['paused', 'cloud.signedOut'], 'download/snow': ['paused', null] })
    off()
    expect(new Set(seen)).toEqual(new Set(['upload/rain']))
  })
})
