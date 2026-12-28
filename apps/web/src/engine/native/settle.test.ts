import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { HANDOFF_SCHEMA_VERSION, type Job, SPACE } from '../../data/index.ts'
import type { NativeAiBatchStatus } from '../../platform/index.ts'
import * as platform from '../../platform/index.ts'
import { queue } from '../queue/index.ts'
import { deleteHandoff, digestStrings, getHandoff, handoffNativeAiBatch, type NativeHandoffRecord, recoverNativeBackground, saveHandoff, settleNative, settleNativeAi } from './index.ts'

const JOB = { id: 'explain/book/c001', bookId: 'book', kind: 'explain', state: 'running', done: 0, total: 3, cost: 0, error: null, order: 1 } as Job
const OLD = 'explain_book_old'
/** 一条假的原生队列。状态由测试推着走 */
function fakeQueue(first: Partial<NativeAiBatchStatus>) {
  let state = { exists: true, jobId: OLD, bookId: 'book', kind: 'explain', space: SPACE, inputDigest: 'old', done: 1, failed: 0, total: 3, errorReason: '', ...first } as NativeAiBatchStatus
  const listeners = new Set<(event: never) => void>()
  const { nativeAiQueue } = platform
  vi.spyOn(platform, 'hasNativeAiQueue').mockReturnValue(true)
  vi.spyOn(platform, 'hasNativeTransfer').mockReturnValue(false)
  const list = vi.spyOn(nativeAiQueue, 'listJobs').mockImplementation(async () => (state.exists ? [state as never] : []))
  const enqueue = vi.spyOn(nativeAiQueue, 'enqueueBatch').mockImplementation(async (batch) => {
    state = { ...state, exists: true, jobId: batch.jobId, inputDigest: batch.inputDigest, status: 'done', errorReason: '', done: batch.items.length, total: batch.items.length } as never
    return { ok: true, jobId: batch.jobId, total: batch.items.length } as never
  })
  vi.spyOn(nativeAiQueue, 'getStatus').mockImplementation(async (id) => (state.exists && state.jobId === id ? state : null))
  vi.spyOn(nativeAiQueue, 'readResult').mockResolvedValue(null)
  vi.spyOn(nativeAiQueue, 'onEvent').mockImplementation((receive) => {
    listeners.add(receive as never)
    return () => listeners.delete(receive as never)
  })
  const resume = vi.spyOn(nativeAiQueue, 'resume').mockImplementation(async () => {
    state = { ...state, status: 'running' }
    return { ok: true } as never
  })
  const ack = vi.spyOn(nativeAiQueue, 'ack').mockImplementation(async () => {
    state = { ...state, exists: false }
    return true
  })
  const drop = vi.spyOn(nativeAiQueue, 'dropBatch').mockImplementation(async () => {
    state = { ...state, exists: false }
    return { ok: true } as never
  })
  return {
    list,
    enqueue,
    resume,
    ack,
    drop,
    move(next: Partial<NativeAiBatchStatus>) {
      state = { ...state, ...next }
      for (const one of listeners) one({ ...state, state: state.status, reason: state.errorReason } as never)
    },
  }
}
const old: NativeHandoffRecord = { schemaVersion: HANDOFF_SCHEMA_VERSION, businessJobId: JOB.id, nativeJobId: OLD, kind: 'explain', phase: 'submitted', space: SPACE, accountId: '', server: '', bookId: 'book', inputDigest: 'old', consumedItems: [], itemStates: {}, explainItems: [], updatedAt: 1 }
const later = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))
beforeEach(() => saveHandoff(old))
afterEach(async () => {
  await deleteHandoff(OLD)
  vi.restoreAllMocks()
  // 上一次没有收好的不带到下一项
  await recoverNativeBackground()
})

test('重开时上一批还在做：跟着它做完再算还差什么，不另交一批', async () => {
  const native = fakeQueue({ status: 'running' })
  const shown: unknown[] = []
  let settled = false
  const waiting = settleNativeAi(
    JOB,
    () => true,
    false,
    (part) => shown.push(part.activity?.units),
  ).then(() => {
    settled = true
  })
  await later()
  expect(settled).toBe(false)
  native.move({ status: 'running', done: 2 })
  await later()
  native.move({ status: 'done', done: 3 })
  await waiting
  expect(shown).toContainEqual({ done: 2, total: 3 })
  expect(native.enqueue).not.toHaveBeenCalled()
})

test('上一批是人停下的：没有点继续就还停着；点了才接着做', async () => {
  const native = fakeQueue({ status: 'paused_user' })
  const pause = vi.spyOn(queue, 'pause').mockReturnValue(undefined as never)
  await settleNativeAi(JOB, () => true)
  expect(pause).toHaveBeenCalledWith(JOB.id)
  expect(native.resume).not.toHaveBeenCalled()
  const waiting = settleNativeAi(JOB, () => true, true)
  await later()
  expect(native.resume).toHaveBeenCalled()
  native.move({ status: 'done', done: 3 })
  await waiting
})

test('结果还没有收好：任务停在这里说出原因，不去算还差什么；别的任务不受影响；收好以后放行', async () => {
  const native = fakeQueue({ status: 'done', done: 3 })
  native.list.mockRejectedValue(new Error('storage.full'))
  await expect(recoverNativeBackground()).rejects.toThrow('storage.full')
  // 连列表都读不出来，不知道是谁的，都先停着
  await expect(settleNativeAi(JOB, () => true)).rejects.toThrow('storage.full')
  await expect(settleNative('explain/other/c001')).rejects.toThrow('storage.full')

  native.list.mockResolvedValue([{ jobId: OLD, bookId: 'book', kind: 'explain', space: SPACE, status: 'cancelled', inputDigest: 'old', done: 1, failed: 0, total: 3, errorReason: '' } as never])
  native.ack.mockRejectedValue(new Error('storage.write'))
  await expect(recoverNativeBackground()).rejects.toThrow('storage.write')
  await expect(settleNative(JOB.id)).rejects.toThrow('storage.write')
  await expect(settleNative('explain/other/c001')).resolves.toBeUndefined()

  native.list.mockResolvedValue([])
  await expect(settleNative(JOB.id)).resolves.toBeUndefined()
})

const items = [{ itemId: 'a', service: 'openrouter' as const, operation: 'chat' as const, body: '{}' }]
const batch = (over = {}) => handoffNativeAiBatch({ businessJobId: JOB.id, kind: 'explain', bookId: 'book', title: '', items, explainItems: [], running: () => true, ...over })

test('原生已完成但回答损坏，明确返回待补的批次，换编号后重新提交', async () => {
  const native = fakeQueue({ exists: false })
  vi.mocked(platform.nativeAiQueue.readResult).mockResolvedValue({ ready: true, text: '{' } as never)
  const result = await batch({ explainItems: [{ itemId: 'a' }] })
  expect(result).toMatchObject({ status: 'failed', incomplete: [{ itemId: 'a', issue: 'invalid-json' }] })
  await batch({ items: [{ ...items[0], itemId: 'b' }] })
  expect(native.enqueue).toHaveBeenCalledTimes(2)
  expect(native.drop).toHaveBeenCalledOnce()
})
test('上一批不知道算没算钱：自动接着做时不发，人点了重试才重新交', async () => {
  const native = fakeQueue({ status: 'failed', errorReason: 'uncertain' })
  await expect(batch()).rejects.toThrow('jobs.uncertain')
  expect(native.enqueue).not.toHaveBeenCalled()
  await batch({ manualResume: true })
  expect(native.enqueue).toHaveBeenCalledOnce()
})

test('还差的变了，上一批已经到头：先收下，再丢掉旧的，只留一批', async () => {
  const native = fakeQueue({ status: 'failed', errorReason: 'items', failed: 1, done: 2 })
  // 有一项一直没有结果，收不完，所以旧的清单还在
  await saveHandoff({ ...old, explainItems: [{ itemId: 'x', keys: ['k'], sentences: [] } as never] })
  await batch()
  const id = `explain_book_${digestStrings(['explain', 'book', '', '', '', '', 'a:2'])}`
  expect(native.drop).toHaveBeenCalledWith(OLD, SPACE)
  expect(native.enqueue.mock.calls[0]?.[0]).toMatchObject({ jobId: id })
  expect(await getHandoff(OLD)).toBeUndefined()
  await deleteHandoff(id)
})
