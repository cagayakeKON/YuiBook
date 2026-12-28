import { DESKTOP_CHUNK } from '@yuibook/shared/desktop-names'
import type { NativeTransferEvent, NativeTransferRequest, NativeTransferSummary } from '../android/transfer.ts'
import { desktop, onDesktop } from './bridge.ts'

/** 把大文件一段一段交给主进程。中途取消或出错，已经写的那一份也收回 */
export async function stage(area: 'upload' | 'ai', space: string, bookId: string, handle: string, blob: Blob, isCancelled?: () => boolean, progress?: (done: number) => void): Promise<{ sizeBytes: number; handle: string } | null> {
  const bridge = desktop()
  if (!bridge) return null
  const { session } = await bridge.stageBegin({ space, area, bookId, handle, size: blob.size })
  try {
    progress?.(0)
    for (let offset = 0; offset < blob.size; offset += DESKTOP_CHUNK) {
      if (isCancelled?.()) break
      const { written } = await bridge.stageWrite({ space, session, bytes: new Uint8Array(await blob.slice(offset, offset + DESKTOP_CHUNK).arrayBuffer()) })
      progress?.(written)
    }
    if (isCancelled?.()) {
      await bridge.stageAbort({ space, session })
      return null
    }
    return { sizeBytes: (await bridge.stageCommit({ space, session })).size, handle }
  } catch (error) {
    await bridge.stageAbort({ space, session }).catch(() => undefined)
    throw error
  }
}

const add = async (direction: 'download' | 'upload', { space = '', ...req }: NativeTransferRequest) => {
  const added = await desktop()?.transferAdd({ direction, space, ...req, handle: req.handle ?? req.jobId })
  return added ? { ok: true, ...added } : null
}
/** 和 android/transfer.ts 同样的用法。上面的交接、恢复和确认两边共用 */
export const desktopTransfer = {
  enqueueDownload: (req: NativeTransferRequest) => add('download', req),
  enqueueUpload: (req: NativeTransferRequest) => add('upload', req),
  stageUploadBlob: (space: string, bookId: string, handle: string, blob: Blob, isCancelled?: () => boolean, progress?: (done: number) => void) => stage('upload', space, bookId, handle, blob, isCancelled, progress),
  async readBookFileAsBlob(space: string, bookId: string, handle: string, mimeType = 'application/octet-stream'): Promise<Blob | null> {
    const bridge = desktop()
    if (!bridge) return null
    const chunks: Uint8Array<ArrayBuffer>[] = []
    for (let offset = 0; ; ) {
      const { exists, bytes, end } = await bridge.transferRead({ space, bookId, handle, offset, length: DESKTOP_CHUNK })
      if (!exists) return null
      chunks.push(bytes)
      offset += bytes.byteLength
      if (end || !bytes.byteLength) return new Blob(chunks, { type: mimeType })
    }
  },
  pause: async (jobId: string, space = '') => desktop()?.transferPause({ space, jobId }),
  resume: async (jobId: string, space = '') => desktop()?.transferResume({ space, jobId }),
  cancel: async (jobId: string, space = '') => desktop()?.transferCancel({ space, jobId }),
  pauseSpace: async (space = '') => desktop()?.workPause({ space }),
  getStatus: async (jobId: string, space = '', recoverDigest?: string): Promise<NativeTransferSummary | null> => (await desktop()?.transferStatus({ space, jobId, ...(recoverDigest && { recoverDigest }) })) ?? null,
  listJobs: async (space = ''): Promise<NativeTransferSummary[]> => (await desktop()?.transferList({ space, unacked: false })) ?? [],
  listUnacked: async (space = ''): Promise<NativeTransferSummary[]> => (await desktop()?.transferList({ space, unacked: true })) ?? [],
  ack: async (jobId: string, space = ''): Promise<boolean> => (await desktop()?.transferAck({ space, jobId })) ?? false,
  onEvent: (fn: (event: NativeTransferEvent) => void) => onDesktop('transfer', ({ status, ...row }) => fn({ ...row, state: status === 'pending' ? 'running' : status, localPath: '' })),
}
