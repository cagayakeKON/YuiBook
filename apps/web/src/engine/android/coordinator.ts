import type { HeardPack } from '@yuibook/shared'
import { contentStore, deleteNativeHandoff, type ExplainRow, explainTable, findNativeHandoffByBusinessId, getData, getNativeHandoff, HANDOFF_SCHEMA_VERSION, ledger, type NativeHandoffKind, type SoundRow, SPACE, type Spent, saveNativeHandoff, soundTable, type What } from '../../data/index.ts'
import { accountHere, serverHere } from '../../data/space.ts'
import { commitNativeDownload, commitNativeUpload, commitNativeUploadConflict } from '../../data/sync/index.ts'
import { report } from '../../diagnostics.ts'
import { background } from '../../errors.ts'
import { hasNativeAiQueue, hasNativeAudioTranscoder, hasNativeTransfer, type NativeAiBatchItem, type NativeAiUnackedSummary, type NativeTransferSummary, nativeAiQueue, nativeConcatAndCompress, nativeReadAudioBlob, nativeTransfer } from '../../platform/index.ts'
import { modelFor } from '../models.ts'
import { queue } from '../queue/index.ts'
import { consumeAlignItems } from './consumeAlign.ts'
import { consumeExplainItems } from './consumeExplain.ts'
import { consumeSpeechItems } from './consumeSpeech.ts'
import { base64ToUint8, digestStrings, type NativeHandoffRecord, type SerializableAlignItem, type SerializableExplainItem, type SerializableSpeechItem } from './types.ts'

export const saveHandoff = (rec: NativeHandoffRecord): Promise<void> => saveNativeHandoff(rec)
export const getHandoff = (nativeJobId: string): Promise<NativeHandoffRecord | undefined> => getNativeHandoff<NativeHandoffRecord>(nativeJobId)
export const findHandoffByBusinessId = (businessJobId: string, kind: NativeHandoffKind): Promise<NativeHandoffRecord | undefined> => findNativeHandoffByBusinessId<NativeHandoffRecord>(businessJobId, kind)
export const deleteHandoff = (nativeJobId: string): Promise<void> => deleteNativeHandoff(nativeJobId)

export interface ConsumeAiDeps {
  space: string
  readResult(jobId: string, itemId: string, space: string): Promise<{ ready: boolean; failed?: boolean; error?: string; text?: string; base64?: string } | null>
  ack(jobId: string, space: string): Promise<boolean>
  saveHandoff(rec: NativeHandoffRecord): Promise<void>
  deleteHandoff(nativeJobId: string): Promise<void>
  putExplains(rows: ExplainRow[]): Promise<void>
  putAlignPack(path: string, pack: HeardPack): Promise<void>
  putSingleSound(row: SoundRow, bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<void>
  putChapterSound(file: string, mimeType: string, data: Uint8Array<ArrayBuffer> | Blob, rows: readonly SoundRow[]): Promise<void>
  concatChapterAudio?(space: string, aiJobId: string, itemIds: string[], outputName: string): Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> | Blob; segments: { startMs: number; endMs: number }[] } | null>
  addUsage(what: What, spent: Partial<Spent>, dedupKey: string): Promise<void>
  now?: () => number
}

/**
 * 幂等消费一个原生 AI 批次的落盘结果：
 * - 核对 schemaVersion、space 与 inputDigest 归属
 * - 逐项耐久落盘，部分失败绝不丢弃已付费成果
 * - 只有当所有项均已落盘为明确终态（saved/refused/permanent_failed/cancelled）且原生到达终态时才调用 ack
 */
export async function consumeAiBatchResult(
  summary: Pick<NativeAiUnackedSummary, 'jobId' | 'status' | 'errorReason'> & { space?: string | undefined; inputDigest?: string | undefined },
  handoff: NativeHandoffRecord,
  deps: ConsumeAiDeps,
): Promise<{ consumed: number; failedItems: number; retryableItems: number; allSettled: boolean; acked: boolean }> {
  if (handoff.space !== deps.space) return { consumed: 0, failedItems: 0, retryableItems: 0, allSettled: false, acked: false }
  if (summary.space !== undefined && summary.space !== deps.space) return { consumed: 0, failedItems: 0, retryableItems: 0, allSettled: false, acked: false }
  if (summary.inputDigest && handoff.inputDigest && summary.inputDigest !== handoff.inputDigest) {
    return { consumed: 0, failedItems: 0, retryableItems: 0, allSettled: false, acked: false }
  }

  const now = deps.now ?? Date.now
  let outcome = { consumed: 0, failedItems: 0, retryableItems: 0, allSettled: true }

  if (handoff.kind === 'explain') {
    outcome = await consumeExplainItems(summary.jobId, summary.status, handoff, {
      space: deps.space,
      readResult: deps.readResult,
      saveHandoff: deps.saveHandoff,
      putExplains: deps.putExplains,
      addUsage: deps.addUsage,
      now,
    })
  } else if (handoff.kind === 'speech') {
    outcome = await consumeSpeechItems(summary.jobId, summary.status, handoff, {
      space: deps.space,
      readResult: deps.readResult,
      saveHandoff: deps.saveHandoff,
      putSingleSound: deps.putSingleSound,
      putChapterSound: deps.putChapterSound,
      concatChapterAudio: deps.concatChapterAudio,
      addUsage: deps.addUsage,
      now,
    })
  } else if (handoff.kind === 'align') {
    outcome = await consumeAlignItems(summary.jobId, summary.status, handoff, {
      space: deps.space,
      readResult: deps.readResult,
      saveHandoff: deps.saveHandoff,
      putAlignPack: deps.putAlignPack,
      addUsage: deps.addUsage,
      now,
    })
  }

  const terminal = summary.status === 'done' || summary.status === 'failed' || summary.status === 'cancelled'
  let acked = false
  // 只有每项均已耐久定态才允许 ack；仍有可重试项时保留原生目录，防止误删已付费数据
  if (terminal && outcome.allSettled) {
    handoff.phase = 'settled'
    handoff.updatedAt = now()
    await deps.saveHandoff(handoff)
    acked = await deps.ack(summary.jobId, deps.space)
    if (acked) await deps.deleteHandoff(handoff.nativeJobId)
  }
  return { ...outcome, acked }
}

async function concatNativeChapterAudio(space: string, aiJobId: string, itemIds: string[], outputName: string): Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> | Blob; segments: { startMs: number; endMs: number }[] } | null> {
  if (!hasNativeAudioTranscoder()) return null
  const transcoded = await nativeConcatAndCompress({ space, aiJobId, itemIds, outputName, returnBase64: true })
  if (!transcoded) return null
  const mimeType = transcoded.mimeType || 'audio/mp4'
  let data: Uint8Array<ArrayBuffer> | Blob | null = null
  if (transcoded.base64) {
    data = base64ToUint8(transcoded.base64)
  } else if (transcoded.handle) {
    data = await nativeReadAudioBlob(space, transcoded.handle, mimeType)
  }
  if (!data) return null
  return { mimeType, data, segments: transcoded.segments ?? [] }
}

/** 恢复一条已结束的原生传输任务：先校验归属、游标连续性与内容摘要，落库成功后再 ack */
async function recoverSingleTransfer(summary: NativeTransferSummary): Promise<void> {
  if (summary.space !== SPACE) return
  const handoff = await getHandoff(summary.jobId)
  if (!handoff || handoff.space !== SPACE) {
    report({ area: 'sync', level: summary.status === 'failed' ? 'warning' : 'info', code: summary.status === 'failed' ? 'sync.transfer' : 'sync.unmatched' }, summary.errorCode)
    return
  }
  const currentAccount = accountHere()?.id ?? ''
  if (handoff.accountId && currentAccount && handoff.accountId !== currentAccount) return

  if (summary.status === 'done') {
    if (handoff.kind === 'download' && handoff.remotePath && handoff.handle) {
      const blob = await nativeTransfer.readBookFileAsBlob(SPACE, handoff.bookId, handoff.handle, handoff.mimeType || 'application/octet-stream')
      if (!blob) return
      const committed = await commitNativeDownload(handoff.remotePath, {
        expectedSeq: handoff.seq ?? 0,
        expectedEpoch: handoff.epoch,
        expectedParts: handoff.parts,
        blob,
      })
      if (!committed) return
    } else if (handoff.kind === 'upload' && handoff.remotePath) {
      const committed = await commitNativeUpload(handoff.remotePath, {
        seq: summary.seq || handoff.seq || 0,
        from: summary.fromSeq ?? -1,
        epoch: summary.epoch || handoff.epoch || '',
        expectedUnsentId: handoff.unsentId,
        expectedUnsentMark: handoff.unsentMark,
        expectedParts: handoff.parts,
        expectedType: handoff.mimeType,
      })
      if (!committed) return
    }
    handoff.phase = 'settled'
    await saveHandoff(handoff)
    report({ area: 'sync', level: 'info', code: 'sync.done' })
    if (await nativeTransfer.ack(summary.jobId, SPACE)) await deleteHandoff(handoff.nativeJobId)
  } else if (summary.status === 'failed') {
    if (handoff.kind === 'upload' && summary.errorCode === 'other' && summary.otherJson && handoff.remotePath) {
      const handled = await commitNativeUploadConflict(handoff.remotePath, summary.otherJson)
      if (!handled) return
    }
    report({ area: 'sync', level: 'warning', code: 'sync.transfer' }, summary.errorCode)
    if (await nativeTransfer.ack(summary.jobId, SPACE)) await deleteHandoff(handoff.nativeJobId)
  } else if (summary.status === 'cancelled') {
    report({ area: 'sync', level: 'info', code: 'task.cancel' })
    if (await nativeTransfer.ack(summary.jobId, SPACE)) await deleteHandoff(handoff.nativeJobId)
  }
}

let inFlightRecovery: Promise<void> | null = null
let recoveryDirty = false

/** 统一的去重恢复入口：启动时（queue.start 之前）、切回前台、以及收到原生终态/暂停事件时共用 */
export async function recoverNativeBackground(): Promise<void> {
  if (!hasNativeTransfer() && !hasNativeAiQueue()) return
  if (inFlightRecovery) {
    recoveryDirty = true
    return inFlightRecovery
  }
  const run = async () => {
    do {
      recoveryDirty = false
      if (hasNativeTransfer()) {
        for (const job of await nativeTransfer.listUnacked(SPACE)) {
          await recoverSingleTransfer(job)
        }
      }
      if (hasNativeAiQueue()) {
        for (const job of await nativeAiQueue.listJobs(SPACE)) {
          const handoff = await getHandoff(job.jobId)
          if (!handoff) {
            if (job.status === 'cancelled') await nativeAiQueue.ack(job.jobId, SPACE)
            continue
          }
          if (job.status === 'paused_user') {
            // 通知栏或用户主动暂停：同步暂停业务队列，绝不自动恢复
            const biz = queue.jobs.getState()[handoff.businessJobId]
            if (biz && (biz.state === 'running' || biz.state === 'waiting')) queue.pause(handoff.businessJobId)
            continue
          }
          if (job.status === 'paused_timeout') {
            const biz = queue.jobs.getState()[handoff.businessJobId]
            if (biz && (biz.state === 'running' || biz.state === 'waiting')) {
              await nativeAiQueue.resume(job.jobId, SPACE)
            }
            continue
          }
          if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') {
            await consumeAiBatchResult(job, handoff, {
              space: SPACE,
              readResult: (j, i, s) => nativeAiQueue.readResult(j, i, s),
              ack: (j, s) => nativeAiQueue.ack(j, s),
              saveHandoff,
              deleteHandoff,
              putExplains: (rows) => explainTable.put(rows).then(() => undefined),
              putAlignPack: (path, pack) => contentStore.put(path, pack),
              putSingleSound: (row, bytes, mime) => soundTable.put(row, bytes, mime).then(() => undefined),
              putChapterSound: (file, mime, data, rows) => soundTable.putChapter(file, mime, data, rows),
              concatChapterAudio: concatNativeChapterAudio,
              addUsage: (what, spent, dedupKey) => ledger.add(what, spent, undefined, dedupKey),
            })
          }
        }
      }
    } while (recoveryDirty)
  }
  inFlightRecovery = run().finally(() => {
    inFlightRecovery = null
  })
  return inFlightRecovery
}

export function startNativeBackgroundCoordinator(): () => void {
  const offs: (() => void)[] = []
  if (hasNativeTransfer()) {
    offs.push(
      nativeTransfer.onEvent((ev) => {
        if (ev.space === SPACE && (ev.state === 'done' || ev.state === 'failed' || ev.state === 'cancelled' || ev.state === 'paused')) {
          void background(() => recoverNativeBackground(), { area: 'sync', code: 'sync.transfer', level: 'warning', recovering: true })
        }
      }),
    )
  }
  if (hasNativeAiQueue()) {
    offs.push(
      nativeAiQueue.onEvent((ev) => {
        if (ev.space === SPACE && (ev.state === 'done' || ev.state === 'failed' || ev.state === 'cancelled' || ev.state === 'paused_user' || ev.state === 'paused_timeout')) {
          void background(() => recoverNativeBackground(), { area: 'jobs', code: 'jobs.failed', level: 'warning', recovering: true })
        }
      }),
    )
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      void background(() => recoverNativeBackground(), { area: 'jobs', code: 'app.capability', level: 'warning', recovering: true })
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible)
    offs.push(() => document.removeEventListener('visibilitychange', onVisible))
  }
  return () => {
    for (const off of offs) off()
  }
}

export async function handoffNativeTransfer(params: {
  resumePaused?: boolean
  direction: 'download' | 'upload'
  businessJobId: string
  bookId: string
  title: string
  remotePath: string
  mimeType: string
  totalBytes: number
  parts?: string[]
  epoch: string
  seq: number
  unsentId?: string
  unsentMark?: number
  blob?: Blob
}): Promise<{ state: 'done' | 'waiting' | 'paused' | 'failed'; nativeJobId?: string }> {
  if (!hasNativeTransfer()) return { state: 'failed' }
  const server = serverHere() || (typeof location !== 'undefined' ? location.origin : '')
  const accountId = accountHere()?.id ?? ''
  if (!server || !accountId) return { state: 'failed' }

  const inputDigest = digestStrings([params.direction, params.remotePath, params.epoch, String(params.seq), String(params.totalBytes), ...(params.parts ?? [])])
  const existing = await findHandoffByBusinessId(params.businessJobId, params.direction)
  const nativeJobId = existing?.inputDigest === inputDigest ? existing.nativeJobId : `${params.direction}_${params.bookId}_${inputDigest}`

  if (existing && existing.inputDigest === inputDigest) {
    if (existing.space !== SPACE || existing.accountId !== accountId || existing.server !== server) return { state: 'failed' }
    const st = await nativeTransfer.getStatus(existing.nativeJobId, SPACE, inputDigest)
    if (st?.exists) {
      if (st.status === 'paused') {
        if (!params.resumePaused) return { state: 'paused', nativeJobId: existing.nativeJobId }
        await nativeTransfer.resume(existing.nativeJobId, SPACE)
        return { state: 'waiting', nativeJobId: existing.nativeJobId }
      }
      if (st.status === 'done' || st.status === 'failed' || st.status === 'cancelled') {
        await recoverNativeBackground()
        return { state: st.status === 'done' ? 'done' : 'failed', nativeJobId: existing.nativeJobId }
      }
      return { state: 'waiting', nativeJobId: existing.nativeJobId }
    }
    if (existing.phase === 'settled') return { state: 'done', nativeJobId: existing.nativeJobId }
  }

  const handle = `${params.direction}_${params.remotePath.replace(/[^a-zA-Z0-9._-]/g, '_')}`
  if (params.direction === 'upload' && params.blob) {
    const staged = await nativeTransfer.stageUploadBlob(SPACE, params.bookId, handle, params.blob)
    if (!staged) return { state: 'failed' }
  }

  const record: NativeHandoffRecord = {
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    nativeJobId,
    businessJobId: params.businessJobId,
    kind: params.direction,
    phase: 'preparing',
    space: SPACE,
    accountId,
    server,
    bookId: params.bookId,
    remotePath: params.remotePath,
    handle,
    mimeType: params.mimeType,
    totalBytes: params.totalBytes,
    parts: params.parts,
    epoch: params.epoch,
    seq: params.seq,
    unsentId: params.unsentId,
    unsentMark: params.unsentMark,
    inputDigest,
    consumedItems: [],
    itemStates: {},
    updatedAt: Date.now(),
  }
  await saveHandoff(record)

  const req = {
    space: SPACE,
    jobId: nativeJobId,
    bookId: params.bookId,
    title: params.title,
    server,
    remotePath: params.remotePath,
    handle,
    mimeType: params.mimeType,
    totalBytes: params.totalBytes,
    parts: params.parts,
    epoch: params.epoch,
    seq: params.seq,
    wifiOnly: false,
    inputDigest,
  }
  const res = params.direction === 'download' ? await nativeTransfer.enqueueDownload(req) : await nativeTransfer.enqueueUpload(req)
  if (!res?.ok) return { state: 'failed', nativeJobId }
  record.phase = 'submitted'
  record.updatedAt = Date.now()
  await saveHandoff(record)
  return { state: 'waiting', nativeJobId }
}

export function waitNativeTransfer(nativeJobId: string, running: () => boolean, progress?: (done: number) => void): Promise<NativeTransferSummary | { status: 'lost' | 'paused' }> {
  return new Promise((resolve) => {
    let settled = false
    let last = 0
    const reportProgress = (done: number) => {
      if (settled || !running() || !Number.isFinite(done) || done <= last) return
      last = done
      progress?.(done)
    }
    const finish = (val: NativeTransferSummary | { status: 'lost' | 'paused' }) => {
      if (settled) return
      settled = true
      off()
      clearInterval(timer)
      resolve(val)
    }
    const inspect = async () => {
      const st = await nativeTransfer.getStatus(nativeJobId, SPACE)
      if (settled) return
      if (!st?.exists) {
        const h = await getHandoff(nativeJobId)
        // 只有交接记录已消费删除或标为 settled 才算完成，否则明确返回 lost
        finish(!h || h.phase === 'settled' ? ({ status: 'done', errorCode: '' } as NativeTransferSummary) : { status: 'lost' })
        return
      }
      if (st.status === 'running') reportProgress(st.doneBytes)
      if (st.status === 'paused') {
        finish({ status: 'paused' })
        return
      }
      if (st.status === 'done' || st.status === 'failed' || st.status === 'cancelled') {
        await recoverNativeBackground()
        finish(st)
      }
    }
    const off = nativeTransfer.onEvent((ev) => {
      if (ev.space !== SPACE || ev.jobId !== nativeJobId) return
      if (ev.state === 'running') reportProgress(ev.doneBytes)
      if (ev.state === 'done' || ev.state === 'failed' || ev.state === 'cancelled' || ev.state === 'paused') void inspect()
    })
    const timer = setInterval(() => {
      if (!running()) {
        void nativeTransfer.pause(nativeJobId, SPACE)
        finish({ status: 'paused' })
        return
      }
      void inspect()
    }, 1000)
  })
}

export type NativeAiOutcomeStatus = 'done' | 'failed' | 'cancelled' | 'paused_user' | 'lost'

/** 业务 AI 批次交由 Android 原生队列并等待明确终态（不将 !st.exists 误判为 done，也不自动恢复用户暂停） */
export async function handoffNativeAiBatch(params: {
  businessJobId: string
  kind: 'explain' | 'speech' | 'align'
  bookId: string
  chapterId?: string
  title: string
  voice?: string
  nativeLang?: string
  model?: string
  concurrency?: number
  items: NativeAiBatchItem[]
  explainItems?: SerializableExplainItem[]
  speechItems?: SerializableSpeechItem[]
  alignItems?: SerializableAlignItem[]
  running: () => boolean
}): Promise<{ done: number; failed: number; status: NativeAiOutcomeStatus }> {
  const inputDigest = digestStrings([params.kind, params.bookId, params.chapterId ?? '', params.model ?? '', params.voice ?? '', params.nativeLang ?? '', ...params.items.map((it) => `${it.itemId}:${it.inputDigest ?? it.stagedBodyHandle ?? it.body?.length ?? it.bodyBase64?.length ?? 0}`)])
  const existing = await findHandoffByBusinessId(params.businessJobId, params.kind)
  const nativeJobId = existing?.inputDigest === inputDigest ? existing.nativeJobId : `${params.kind}_${params.bookId}_${inputDigest}`

  let needEnqueue = true
  if (existing && existing.inputDigest === inputDigest) {
    const st = await nativeAiQueue.getStatus(existing.nativeJobId, SPACE)
    if (st?.exists) {
      needEnqueue = false
      if (st.status === 'paused_user') {
        return { done: st.done ?? 0, failed: st.failed ?? 0, status: 'paused_user' }
      }
      if (st.status === 'paused_timeout') {
        await nativeAiQueue.resume(existing.nativeJobId, SPACE)
      }
    } else if (existing.phase === 'settled') {
      return { done: existing.consumedItems.length, failed: 0, status: 'done' }
    }
  }

  if (needEnqueue) {
    const record: NativeHandoffRecord = {
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      nativeJobId,
      businessJobId: params.businessJobId,
      kind: params.kind,
      phase: 'preparing',
      space: SPACE,
      accountId: accountHere()?.id ?? '',
      server: serverHere(),
      bookId: params.bookId,
      chapterId: params.chapterId,
      nativeLang: params.nativeLang,
      model: params.model,
      voice: params.voice,
      inputDigest,
      explainItems: params.explainItems,
      speechItems: params.speechItems,
      alignItems: params.alignItems,
      consumedItems: existing?.inputDigest === inputDigest ? existing.consumedItems : [],
      itemStates: existing?.inputDigest === inputDigest ? existing.itemStates : {},
      updatedAt: Date.now(),
    }
    await saveHandoff(record)
    const enq = await nativeAiQueue.enqueueBatch({
      space: SPACE,
      jobId: nativeJobId,
      kind: params.kind,
      bookId: params.bookId,
      title: params.title,
      concurrency: params.concurrency ?? 3,
      inputDigest,
      items: params.items,
    })
    if (!enq?.ok) throw new Error('jobs.failed')
    record.phase = 'submitted'
    record.updatedAt = Date.now()
    await saveHandoff(record)
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (result: { done: number; failed: number; status: NativeAiOutcomeStatus }) => {
      if (settled) return
      settled = true
      off()
      clearInterval(timer)
      resolve(result)
    }
    const check = async () => {
      const st = await nativeAiQueue.getStatus(nativeJobId, SPACE)
      if (!st?.exists) {
        const h = await getHandoff(nativeJobId)
        if (!h || h.phase === 'settled') {
          finish({ done: params.items.length, failed: 0, status: 'done' })
        } else {
          finish({ done: h.consumedItems.length, failed: 0, status: 'lost' })
        }
        return
      }
      if (st.status === 'paused_user') {
        finish({ done: st.done ?? 0, failed: st.failed ?? 0, status: 'paused_user' })
        return
      }
      if (st.status === 'done' || st.status === 'failed' || st.status === 'cancelled') {
        await recoverNativeBackground()
        const after = await getHandoff(nativeJobId)
        const allOk = st.status === 'done' && (!after || after.phase === 'settled')
        finish({
          done: st.done ?? 0,
          failed: st.failed ?? 0,
          status: st.status === 'cancelled' ? 'cancelled' : allOk ? 'done' : 'failed',
        })
      }
    }
    const off = nativeAiQueue.onEvent((ev) => {
      if (ev.space !== SPACE || ev.jobId !== nativeJobId) return
      if (ev.state === 'done' || ev.state === 'failed' || ev.state === 'cancelled' || ev.state === 'paused_user') void check()
    })
    const timer = setInterval(() => {
      if (!params.running()) {
        void nativeAiQueue.pause(nativeJobId, SPACE)
        finish({ done: 0, failed: 0, status: 'paused_user' })
        return
      }
      void check()
    }, 1000)
  })
}

export function currentExplainModelId(): string {
  return modelFor('text').id
}

export function currentSpeechModelId(): string {
  return modelFor('speech').id
}

export function bookTitleOf(bookId: string): string {
  return getData().library.book(bookId)?.record.title || 'YuiBook'
}
