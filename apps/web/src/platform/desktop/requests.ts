import type { NativeAiBatchRequest, NativeAiBatchStatus, NativeAiItemResult, NativeAiQueueEvent, NativeAiUnackedSummary } from '../android/requests.ts'
import { desktop, onDesktop } from './bridge.ts'
import { stage } from './transfer.ts'

/** 和 android/requests.ts 同样的用法。请求仍由这台设备直接发给服务商 */
export const desktopAiQueue = {
  stageBodyBlob: (space: string, handle: string, blob: Blob, isCancelled?: () => boolean) => stage('ai', space, '', handle, blob, isCancelled),
  async enqueueBatch({ space = '', debugBaseUrl: _, ...req }: NativeAiBatchRequest) {
    const added = await desktop()?.aiAdd({ space, ...req })
    return added ? { ok: true, ...added } : null
  },
  pause: async (jobId: string, space = '') => desktop()?.aiPause({ space, jobId }),
  pauseSpace: async (space = '') => desktop()?.workPause({ space }),
  resume: async (jobId: string, space = '') => desktop()?.aiResume({ space, jobId }),
  cancel: async (jobId: string, space = '') => desktop()?.aiCancel({ space, jobId }),
  getStatus: async (jobId: string, space = ''): Promise<NativeAiBatchStatus | null> => (await desktop()?.aiStatus({ space, jobId })) ?? null,
  listJobs: async (space = ''): Promise<NativeAiUnackedSummary[]> => (await desktop()?.aiList({ space, unacked: false })) ?? [],
  listUnacked: async (space = ''): Promise<NativeAiUnackedSummary[]> => (await desktop()?.aiList({ space, unacked: true })) ?? [],
  ack: async (jobId: string, space = ''): Promise<boolean> => (await desktop()?.aiAck({ space, jobId })) ?? false,
  readResult: async (jobId: string, itemId: string, space = ''): Promise<NativeAiItemResult | null> => (await desktop()?.aiResult({ space, jobId, itemId })) ?? null,
  dropBatch: async (jobId: string, space = '') => desktop()?.aiDrop({ space, jobId }),
  onEvent: (fn: (event: NativeAiQueueEvent) => void) => onDesktop('ai', ({ status, errorReason, ...row }) => fn({ ...row, state: status, reason: errorReason })),
}
