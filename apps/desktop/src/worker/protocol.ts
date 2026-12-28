import type { DesktopAi, DesktopAiBatch, DesktopAiResult, DesktopService, DesktopTransfer, DesktopTransferJob } from '../main/shared.ts'
import type { Key } from './batches.ts'
import type { Login } from './transfers.ts'

interface Job {
  space: string
  jobId: string
}
/** 主进程能叫后台做的事。网页给的内容在主进程里核对过才转过来 */
export interface WorkerCalls {
  setup(input: { root: string; cache: string }): void
  enter(input: { space: string | null }): void
  hold(input: { on: boolean }): void
  /** 停收以后等在途的收完 */
  idle(): void
  wake(): void
  pauseSpace(input: { space: string }): void
  cacheUse(): { bytes: number; needed: number }
  cacheClear(): { bytes: number; needed: number }
  stageBegin(input: { space: string; area: 'upload' | 'ai'; bookId: string; handle: string; size: number }): { session: string }
  stageWrite(input: { space: string; session: string; bytes: Uint8Array }): { written: number }
  stageCommit(input: { space: string; session: string }): { size: number }
  stageAbort(input: { space: string; session: string }): void
  transferAdd(input: DesktopTransferJob & { direction: 'download' | 'upload' }): { jobId: string; handle: string }
  transferRead(input: { space: string; bookId: string; handle: string; offset: number; length: number }): { exists: boolean; bytes: Uint8Array<ArrayBuffer>; end: boolean }
  transferPause(input: Job): void
  transferResume(input: Job): void
  transferCancel(input: Job): void
  transferStatus(input: Job & { recoverDigest?: string | undefined }): DesktopTransfer | null
  transferList(input: { space: string; unacked: boolean }): DesktopTransfer[]
  transferAck(input: Job): boolean
  aiAdd(input: DesktopAiBatch): { jobId: string; total: number }
  aiPause(input: Job): void
  aiResume(input: Job): void
  aiCancel(input: Job): void
  aiStatus(input: Job): DesktopAi | null
  aiList(input: { space: string; unacked: boolean }): DesktopAi[]
  aiAck(input: Job): boolean
  aiResult(input: Job & { itemId: string }): DesktopAiResult
  aiDrop(input: Job): void
}
export type WorkerCall = keyof WorkerCalls
export interface Busy {
  transfers: number
  batches: number
  done: number
  total: number
}
export type ToWorker = { type: 'call'; id: number; name: WorkerCall; input: unknown } | { type: 'secret'; id: number; value: Key | Login | null }
export type FromWorker =
  | { type: 'reply'; id: number; ok: true; value: unknown }
  | { type: 'reply'; id: number; ok: false; code: string }
  /** 要用的那一刻才向主进程要，不写进文件，也不留着 */
  | { type: 'key'; id: number; space: string; service: DesktopService }
  | { type: 'login'; id: number; space: string; server: string }
  | { type: 'transfer'; row: DesktopTransfer; title: string }
  | { type: 'ai'; row: DesktopAi; title: string }
  | { type: 'busy'; busy: Busy }
