import type { HeardPack } from '@yuibook/shared'
import {
  type Activity,
  contentStore,
  deleteNativeHandoff,
  type ExplainRow,
  explainTable,
  findNativeHandoffByBusinessId,
  getData,
  getNativeHandoff,
  HANDOFF_SCHEMA_VERSION,
  type Job,
  jobTable,
  ledger,
  type NativeHandoffKind,
  type SoundRow,
  SPACE,
  type Spent,
  saveNativeHandoff,
  soundTable,
  type What,
} from '../../data/index.ts'
import { accountHere, serverHere } from '../../data/space.ts'
import { commitNativeDownload, commitNativeUpload, commitNativeUploadConflict } from '../../data/sync/index.ts'
import { report } from '../../diagnostics.ts'
import { background } from '../../errors.ts'
import { hasNativeAiQueue, hasNativeAudioTranscoder, hasNativeTransfer, type NativeAiBatchItem, type NativeAiBatchStatus, type NativeAiUnackedSummary, type NativeTransferSummary, nativeAiQueue, nativeConcatAndCompress, nativeReadAudioBlob, nativeTransfer } from '../../platform/index.ts'
import { modelFor } from '../models.ts'
import { queue } from '../queue/index.ts'
import { consumeAlignItems } from './consumeAlign.ts'
import { consumeExplainItems } from './consumeExplain.ts'
import { consumeSpeechItems } from './consumeSpeech.ts'
import { pressSpeech } from './pressSpeech.ts'
import { base64ToUint8, digestStrings, type NativeHandoffRecord, type SerializableAlignItem, type SerializableExplainItem, type SerializableSpeechItem } from './types.ts'

import { watchNative } from './watch.ts'

// 等待方先读到实际终态，再允许统一回收。否则 ack 先删了清单，失败和取消也会被当成成功。
const watching = new Set<string>()
const joining = new Map<string, () => void>()

export const saveHandoff = (rec: NativeHandoffRecord): Promise<void> => saveNativeHandoff(rec)
export const getHandoff = (nativeJobId: string): Promise<NativeHandoffRecord | undefined> => getNativeHandoff<NativeHandoffRecord>(nativeJobId)
export const findHandoffByBusinessId = (businessJobId: string, kind: NativeHandoffKind): Promise<NativeHandoffRecord | undefined> => findNativeHandoffByBusinessId<NativeHandoffRecord>(businessJobId, kind)
export const deleteHandoff = (nativeJobId: string): Promise<void> => deleteNativeHandoff(nativeJobId)

export interface ConsumeAiDeps {
  space: string
  readResult(jobId: string, itemId: string, space: string): Promise<{ ready: boolean; failed?: boolean; error?: string; text?: string; base64?: string; type?: string; id?: string } | null>
  ack(jobId: string, space: string): Promise<boolean>
  saveHandoff(rec: NativeHandoffRecord): Promise<void>
  deleteHandoff(nativeJobId: string): Promise<void>
  putExplains(rows: ExplainRow[]): Promise<void>
  putAlignPack(path: string, pack: HeardPack): Promise<void>
  putSingleSound(row: SoundRow, bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<void>
  putChapterSound(file: string, mimeType: string, data: Uint8Array<ArrayBuffer> | Blob, rows: readonly SoundRow[]): Promise<void>
  concatChapterAudio?(space: string, aiJobId: string, itemIds: string[], outputName: string): Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> | Blob; segments: { startMs: number; endMs: number }[] } | null>
  addUsage(what: What, spent: Partial<Spent>, dedupKey: string, unsettled?: { id: string; sound: string }): Promise<void>
  /** 没有原生转码的平台，收到的声音在网页里切好、压小 */
  press?: typeof pressSpeech | undefined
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
      press: deps.press,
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
  joining.get(aiJobId)?.()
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
    // 通知栏取消下载后，冷启动不能让遗留的业务任务又把同一文件排上去。
    if (handoff.kind === 'download' && summary.inputDigest === handoff.inputDigest && !queue.jobs.getState()[handoff.businessJobId]) await jobTable.remove(handoff.businessJobId)
    if (await nativeTransfer.ack(summary.jobId, SPACE)) await deleteHandoff(handoff.nativeJobId)
  }
}

let inFlightRecovery: Promise<void> | null = null
let recoveryDirty = false

/** 网页关闭时从通知栏暂停或取消。只更新同一录音的任务，按原生已保存的结果补齐计数。 */
async function restoreStop(handoff: NativeHandoffRecord, snapshot: NativeAiUnackedSummary) {
  const id = handoff.businessJobId
  const live = queue.jobs.getState()[id]
  const row = live ?? (await jobTable.all()).find((task) => task.id === id)
  if (!row || row.kind !== handoff.kind || row.bookId !== handoff.bookId || row.state === 'done') return
  const item = handoff.alignItems?.[0]
  if (row.alignAudioId && item?.stagedHandle && item.stagedHandle !== `align_${row.bookId}_${row.alignAudioId}_${item.index}`) return
  if (snapshot.status === 'cancelled') {
    if (live) queue.drop(id)
    else await jobTable.remove(id)
    return
  }
  if (live) {
    if (live.state === 'running' || live.state === 'waiting') queue.pause(id)
    return
  }
  const update: Partial<Job> = { state: 'paused', error: null }
  const alignment = row.activity?.alignment
  if (snapshot.done >= 0 && snapshot.done <= snapshot.total) {
    const missing = snapshot.total - snapshot.done
    if (row.kind === 'align' && alignment && alignment.pieces >= snapshot.total) {
      const heard = Math.max(alignment.heard, alignment.pieces - missing)
      update.activity = { stage: 'recognize', alignment: { ...alignment, heard } }
      update.done = heard + alignment.written
    } else if (row.kind === 'speech' && row.total >= snapshot.total) {
      update.done = Math.max(row.done, row.total - missing)
    } else if (row.kind === 'explain') {
      update.activity = { stage: 'explain', units: { done: snapshot.done, total: snapshot.total } }
    }
  }
  await jobTable.change(id, update)
}

const EVERY = '*'
/** 上一次没有收好的，按业务任务记。空的就是都收好了 */
const unsettled = new Map<string, unknown>()
/** 一件没有收好，不耽误收别的 */
async function settling<T>(nativeJobId: string, run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run()
  } catch (error) {
    const handoff = nativeJobId === EVERY ? undefined : await getHandoff(nativeJobId).catch(() => undefined)
    unsettled.set(handoff?.businessJobId ?? EVERY, error)
    return undefined
  }
}
/** 重新算“还差什么”以前叫一次。上次的结果还没有收好，就先收；收不好就停在这里，不然已经付过钱的会再问一遍 */
export async function settleNative(businessJobId: string): Promise<void> {
  if (!unsettled.size) return
  await recoverNativeBackground().catch(() => undefined)
  const error = unsettled.get(EVERY) ?? unsettled.get(businessJobId)
  if (error) throw error
}
const ENDED: readonly string[] = ['done', 'failed', 'cancelled']
/**
 * 付费任务打开时先叫：上一次交出去的那一批还没有做完，就跟着它做完、收好，再算还差什么。
 * 不能只比摘要：重开以后，前后文里别的章节可能还没有读进来，同样的句子摘要也会变，那时另交一批就付了两次钱。
 */
export async function settleNativeAi(job: Job, running: () => boolean, manualResume = false, preview?: (part: Pick<Job, 'activity'>) => void): Promise<void> {
  await settleNative(job.id)
  const { kind } = job
  if (!hasNativeAiQueue() || (kind !== 'explain' && kind !== 'speech' && kind !== 'align')) return
  const handoff = await findHandoffByBusinessId(job.id, kind)
  if (!handoff || handoff.space !== SPACE) return
  const st = await nativeAiQueue.getStatus(handoff.nativeJobId, SPACE)
  if (!st?.exists || ENDED.includes(st.status ?? '')) return
  const total = st.total ?? 0
  // 对齐按整本录音的段数说，这一批只是其中还差的那几段
  const alignment = job.activity?.alignment
  const counted = (done: number): Pick<Activity, 'units' | 'alignment'> => (alignment ? { alignment: { ...alignment, heard: Math.max(alignment.heard, alignment.pieces - total + done) } } : { units: { done, total } })
  const batch = followBatch({ nativeJobId: handoff.nativeJobId, inputDigest: handoff.inputDigest, total, businessJobId: job.id, kind, bookId: job.bookId, running, progress: (activity, done) => preview?.({ activity: { ...activity, ...counted(done) } }) })
  watching.add(handoff.nativeJobId)
  try {
    batch.progress(st)
    if (!(await batch.wake(st, manualResume))) return
    const { status } = await batch.end()
    if (status === 'lost') throw new Error('jobs.failed')
  } finally {
    watching.delete(handoff.nativeJobId)
    joining.delete(handoff.nativeJobId)
  }
}

/** 收一批 AI 结果：停下的照样停着，做完的先落库再回执 */
async function recoverSingleBatch(job: NativeAiUnackedSummary): Promise<void> {
  const handoff = await getHandoff(job.jobId)
  if (!handoff) {
    if (job.status === 'cancelled') await nativeAiQueue.ack(job.jobId, SPACE)
    return
  }
  if (handoff.space !== SPACE || (job.inputDigest && job.inputDigest !== handoff.inputDigest)) return
  if (job.status === 'paused_user') return restoreStop(handoff, job)
  if (job.status === 'paused_timeout') {
    const biz = queue.jobs.getState()[handoff.businessJobId]
    if (!queue.updating() && biz && (biz.state === 'running' || biz.state === 'waiting')) await nativeAiQueue.resume(job.jobId, SPACE)
    return
  }
  if (job.status !== 'done' && job.status !== 'failed' && job.status !== 'cancelled') return
  // 冷启动时业务队列还未装入。先记下通知栏的取消，防止重启后重新付费。
  if (job.status === 'cancelled') await restoreStop(handoff, job)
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
    press: hasNativeAudioTranscoder() ? undefined : pressSpeech,
    addUsage: (what, spent, dedupKey, unsettled) => ledger.add(what, spent, unsettled, dedupKey),
  })
}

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
      unsettled.clear()
      if (hasNativeTransfer()) {
        const list = await settling(EVERY, () => nativeTransfer.listUnacked(SPACE))
        for (const job of list ?? []) if (!watching.has(job.jobId)) await settling(job.jobId, () => recoverSingleTransfer(job))
      }
      if (hasNativeAiQueue()) {
        const list = await settling(EVERY, () => nativeAiQueue.listJobs(SPACE))
        for (const job of list ?? []) if (!watching.has(job.jobId) && job.space === SPACE) await settling(job.jobId, () => recoverSingleBatch(job))
      }
    } while (recoveryDirty)
    for (const error of unsettled.values()) throw error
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
  progressBase?: number
  bookBytes?: number
  running?: () => boolean
  staging?: (done: number) => void
  restored?: (done: number) => void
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
        if (Number.isFinite(st.doneBytes)) params.restored?.(st.doneBytes)
        if (!params.resumePaused && !existing.pausedForUpdate) return { state: 'paused', nativeJobId: existing.nativeJobId }
        await nativeTransfer.resume(existing.nativeJobId, SPACE)
        if (existing.pausedForUpdate) await saveHandoff({ ...existing, pausedForUpdate: false })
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
    const staged = await nativeTransfer.stageUploadBlob(SPACE, params.bookId, handle, params.blob, () => params.running?.() === false, params.staging)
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

  if (params.running?.() === false) return { state: 'paused' }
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
    progressBase: params.progressBase,
    bookBytes: params.bookBytes,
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

type TransferEnd = NativeTransferSummary | { status: 'lost' | 'paused' }
export async function waitNativeTransfer(nativeJobId: string, running: () => boolean, progress?: (done: number, stage?: Activity['stage']) => void): Promise<TransferEnd> {
  let last = 0
  watching.add(nativeJobId)
  try {
    return await watchNative<NativeTransferSummary, TransferEnd>({
      id: nativeJobId,
      running,
      read: () => nativeTransfer.getStatus(nativeJobId, SPACE),
      listen: (receive) =>
        nativeTransfer.onEvent((ev) => {
          if (ev.space === SPACE && ev.jobId === nativeJobId) receive({ ...ev, exists: true, status: ev.state, seq: ev.seq ?? 0 } as NativeTransferSummary)
        }),
      progress(st) {
        if (Number.isFinite(st.doneBytes)) last = Math.max(last, st.doneBytes)
        const stage = st.status === 'waiting_network' ? (st.errorCode === 'network' ? 'network' : 'retry') : st.status === 'pending' ? pendingStage() : st.status === 'done' || (st.totalBytes > 0 && last >= st.totalBytes) ? 'verify' : undefined
        progress?.(last, stage)
      },
      async stop() {
        if (queue.updating()) {
          const handoff = await getHandoff(nativeJobId)
          const status = await nativeTransfer.getStatus(nativeJobId, SPACE, handoff?.inputDigest)
          if (handoff && handoff.space === SPACE && status?.exists && status.status !== 'paused') {
            await saveHandoff({ ...handoff, pausedForUpdate: true })
          }
        }
        await nativeTransfer.pause(nativeJobId, SPACE)
        return { status: 'paused' }
      },
      async finish(st) {
        if (!st || st.exists === false) {
          const h = await getHandoff(nativeJobId)
          return !h || h.phase === 'settled' ? ({ status: 'done', errorCode: '' } as NativeTransferSummary) : { status: 'lost' }
        }
        if (st.status !== 'paused') {
          watching.delete(nativeJobId)
          await recoverNativeBackground()
        }
        return st
      },
    })
  } finally {
    watching.delete(nativeJobId)
  }
}

export type NativeAiOutcomeStatus = 'done' | 'failed' | 'cancelled' | 'paused_user' | 'lost'

function pendingStage(): Activity['stage'] {
  return globalThis.navigator?.onLine === false ? 'network' : 'queued'
}

interface AiOutcome {
  incomplete?: SerializableExplainItem[]
  done: number
  failed: number
  status: NativeAiOutcomeStatus
  /** 每一项都有了结果，剩下的是对方明确拒绝的，再发也一样 */
  settled?: boolean
}

interface Following {
  nativeJobId: string
  inputDigest: string
  total: number
  businessJobId: string
  kind: 'explain' | 'speech' | 'align'
  bookId: string
  running: () => boolean
  progress?: ((activity: Activity, done: number, total: number) => void) | undefined
}
/** 跟着一批做到头：报进度，听暂停，做完先收好再说结果 */
function followBatch({ nativeJobId, inputDigest, total, businessJobId, kind, bookId, running, progress: tell }: Following) {
  let last = 0
  const progress = (st: NativeAiBatchStatus) => {
    if (st.total !== undefined && st.total !== total) return
    if (st.done !== undefined && (!Number.isFinite(st.done) || st.done < last || st.done > total)) return
    last = st.done ?? last
    const { sending, waiting, retryAt, failed } = st
    let stage: Activity['stage'] = kind === 'align' ? 'recognize' : kind
    if (st.status === 'waiting_network') stage = st.errorReason === 'busy' ? 'retry' : 'network'
    else if (st.status === 'pending') stage = pendingStage()
    else if (st.status === 'paused_timeout') stage = 'timeout'
    else if (last === total) stage = 'receive'
    else if (retryAt && !sending && !waiting) stage = 'retry'
    tell?.({ stage, sending, waiting, retryAt, failed }, last, total)
  }
  const paused = (): AiOutcome => ({ done: last, failed: 0, status: 'paused_user' })
  return {
    progress,
    paused,
    /** 停着的叫醒。人停下的，没有再点继续就还停着 */
    async wake(st: NativeAiBatchStatus, manualResume: boolean): Promise<boolean> {
      if (st.status === 'paused_user' && !manualResume) {
        if (running()) queue.pause(businessJobId)
        return false
      }
      if ((st.status === 'paused_timeout' || st.status === 'paused_user') && running()) await nativeAiQueue.resume(nativeJobId, SPACE)
      return true
    },
    end(): Promise<AiOutcome> {
      joining.set(nativeJobId, () => tell?.({ stage: 'join' }, last, total))
      return watchNative<NativeAiBatchStatus, AiOutcome>({
        id: nativeJobId,
        running: running,
        read: async () => {
          const st = await nativeAiQueue.getStatus(nativeJobId, SPACE)
          if (st?.inputDigest && st.inputDigest !== inputDigest) throw new Error('jobs.failed')
          if (st?.status === 'paused_timeout' && running()) await nativeAiQueue.resume(nativeJobId, SPACE)
          return st
        },
        listen: (receive) =>
          nativeAiQueue.onEvent((ev) => {
            if (ev.space === SPACE && ev.jobId === nativeJobId && ev.kind === kind && ev.bookId === bookId) receive({ ...ev, exists: true, status: ev.state, errorReason: ev.reason })
          }),
        progress,
        async stop() {
          // 安装时让原生 Worker 收完在途响应再进入可恢复的 paused_timeout。
          if (queue.updating()) {
            while (queue.updating() && (await nativeAiQueue.getStatus(nativeJobId, SPACE))?.status === 'running') {
              await new Promise((resolve) => setTimeout(resolve, 100))
            }
            return paused()
          }
          await nativeAiQueue.pause(nativeJobId, SPACE)
          return paused()
        },
        async finish(st) {
          if (!st?.exists) {
            const h = await getHandoff(nativeJobId)
            return !h || h.phase === 'settled' ? { done: total, failed: 0, status: 'done' } : { done: h.consumedItems.length, failed: 0, status: 'lost' }
          }
          if (st.status === 'paused_user') {
            if (running()) queue.pause(businessJobId)
            return paused()
          }
          if (st.status === 'cancelled' && running()) queue.drop(businessJobId)
          watching.delete(nativeJobId)
          await recoverNativeBackground()
          if (st.errorReason === 'auth' || st.errorReason === 'balance') {
            const service = kind === 'align' ? 'deepgram' : 'openrouter'
            throw new Error(`${service}.${st.errorReason === 'auth' ? 'key' : 'credit'}`)
          }
          if (st.errorReason === 'uncertain') throw new Error('jobs.uncertain')
          const after = await getHandoff(nativeJobId)
          if (kind === 'explain' && st.status === 'done' && after?.explainItems) {
            await settleNative(businessJobId)
            const incomplete = after.explainItems.filter((item) => item.issue)
            if (incomplete.length && after.explainItems.every((item) => item.issue || after.consumedItems.includes(item.itemId))) {
              return { done: last, failed: incomplete.length, status: 'failed', incomplete }
            }
          }
          const ok = st.status === 'done' && (!after || after.phase === 'settled')
          return { done: last, failed: st.failed ?? 0, status: st.status === 'cancelled' ? 'cancelled' : ok ? 'done' : 'failed', settled: !after || after.phase === 'settled' }
        },
      })
    },
  }
}

/** 业务 AI 批次交由本机后台队列（Android 的 WorkManager、桌面版的后台进程）并等待明确终态（不将 !st.exists 误判为 done，也不自动恢复用户暂停） */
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
  manualResume?: boolean
  progressBase?: number
  prepareItems?: () => Promise<void>
  progress?: (activity: Activity, done: number, total: number) => void
}): Promise<AiOutcome> {
  const inputDigest = digestStrings([params.kind, params.bookId, params.chapterId ?? '', params.model ?? '', params.voice ?? '', params.nativeLang ?? '', ...params.items.map((it) => `${it.itemId}:${it.inputDigest ?? it.stagedBodyHandle ?? it.body?.length ?? it.bodyBase64?.length ?? 0}`)])
  const existing = await findHandoffByBusinessId(params.businessJobId, params.kind)
  const nativeJobId = existing?.inputDigest === inputDigest ? existing.nativeJobId : `${params.kind}_${params.bookId}_${inputDigest}`

  const batch = followBatch({ ...params, nativeJobId, inputDigest, total: params.items.length })
  const { progress, paused } = batch
  // 提交、恢复后可能立即收到终态。在调用原生方法之前就保留本次的回收权。
  watching.add(nativeJobId)
  try {
    let needEnqueue = true
    // 发出去以后断了、不知道算没算钱的，只有人点了重试才再发。做完的那几项收好以后，摘要会变，所以按业务任务认。
    const unsure = existing && (await nativeAiQueue.getStatus(existing.nativeJobId, SPACE))
    if (existing && unsure?.exists && unsure.status === 'failed' && unsure.errorReason === 'uncertain') {
      if (!params.manualResume) throw new Error('jobs.uncertain')
    }
    // 还差的变了，上一批已经到头：做好的先收下，剩下的都在这一批里，旧的不用再留
    if (existing && existing.inputDigest !== inputDigest && unsure?.exists && ENDED.includes(unsure.status ?? '')) {
      if (unsure.status !== 'cancelled') await recoverNativeBackground()
      if (await getHandoff(existing.nativeJobId)) {
        await nativeAiQueue.dropBatch(existing.nativeJobId, SPACE)
        await deleteHandoff(existing.nativeJobId)
      }
    }
    if (existing && existing.inputDigest === inputDigest) {
      const st = await nativeAiQueue.getStatus(existing.nativeJobId, SPACE)
      if (st?.exists) {
        if ((st.space !== undefined && st.space !== SPACE) || (st.inputDigest && st.inputDigest !== inputDigest)) throw new Error('jobs.failed')
        progress(st)
        needEnqueue = false
        if (!(await batch.wake(st, params.manualResume === true))) return paused()
        // 授权恢复后用新凭据重交，原生按相同摘要保留已付费的输出。
        if (st.status === 'failed' && (st.errorReason === 'auth' || st.errorReason === 'balance' || st.errorReason === 'uncertain')) needEnqueue = true
      } else if (existing.phase === 'settled') {
        return { done: existing.consumedItems.length, failed: 0, status: 'done' }
      }
    }

    if (needEnqueue) {
      await params.prepareItems?.()
      if (!params.running()) return paused()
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
      if (!params.running()) return paused()
      const enq = await nativeAiQueue.enqueueBatch({
        progressBase: params.progressBase,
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

    return await batch.end()
  } finally {
    watching.delete(nativeJobId)
    joining.delete(nativeJobId)
  }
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
