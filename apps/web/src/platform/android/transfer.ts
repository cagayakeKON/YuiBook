import { bytesToBase64, isAndroidNative, type ListenerHandle } from './bridge.ts'
import { requestBackgroundNotificationPermission } from './notify.ts'

export interface NativeTransferRequest {
  space?: string
  jobId: string
  bookId: string
  title: string
  server: string
  remotePath: string
  handle?: string
  mimeType?: string
  progressBase?: number
  bookBytes?: number
  totalBytes: number
  parts?: string[]
  epoch?: string
  seq?: number
  wifiOnly?: boolean
  inputDigest?: string
}

export interface NativeTransferEvent {
  jobId: string
  bookId: string
  direction: 'download' | 'upload'
  state: 'running' | 'paused' | 'waiting_network' | 'done' | 'failed' | 'cancelled'
  doneBytes: number
  totalBytes: number
  localPath: string
  errorCode: string
  space?: string
  seq?: number
  fromSeq?: number
  epoch?: string
  otherJson?: string
}

export interface NativeTransferSummary {
  exists?: boolean
  jobId: string
  bookId: string
  direction: string
  status: string
  errorCode: string
  doneBytes: number
  totalBytes: number
  seq: number
  fromSeq?: number
  epoch?: string
  space: string
  handle?: string
  localPath?: string
  otherJson?: string
  inputDigest?: string
}

export interface NativeFileChunk {
  exists: boolean
  totalBytes?: number
  offset?: number
  readBytes?: number
  eof?: boolean
  base64?: string
}

export interface YuiBookTransferPlugin {
  enqueueDownload(req: NativeTransferRequest): Promise<{ ok: boolean; jobId: string; handle: string; uri?: string }>
  enqueueUpload(req: NativeTransferRequest): Promise<{ ok: boolean; jobId: string; handle: string; uri?: string }>
  stageUploadFile(options: { space?: string; bookId: string; handle: string; base64: string }): Promise<{ ok: boolean; sizeBytes: number; handle: string }>
  beginStageUpload(options: { space?: string; bookId: string; handle: string; expectedSize?: number }): Promise<{ sessionId: string; handle: string }>
  writeStageUploadChunk(options: { space?: string; sessionId: string; base64: string }): Promise<{ ok: boolean; writtenBytes: number }>
  commitStageUpload(options: { space?: string; sessionId: string }): Promise<{ ok: boolean; sizeBytes: number; handle: string; uri?: string }>
  abortStageUpload(options: { space?: string; sessionId: string }): Promise<{ ok: boolean }>
  readBookFileChunk(options: { space?: string; bookId: string; handle: string; offset: number; length: number }): Promise<NativeFileChunk>
  pause(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  resume(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  cancel(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  pauseSpace(options: { space?: string }): Promise<{ ok: boolean }>
  getStatus(options: { space?: string; jobId: string; recoverDigest?: string }): Promise<NativeTransferSummary>
  listJobs(options?: { space?: string }): Promise<{ jobs: NativeTransferSummary[] }>
  listUnacked(options?: { space?: string }): Promise<{ jobs: NativeTransferSummary[] }>
  ack(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  addListener(eventName: 'transferEvent', listener: (event: NativeTransferEvent) => void): ListenerHandle | Promise<ListenerHandle>
}

function transferPlugin(): YuiBookTransferPlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookTransfer?: YuiBookTransferPlugin } } }).Capacitor?.Plugins?.YuiBookTransfer ?? null
}

const STAGE_CHUNK_BYTES = 512 * 1024

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const buf = new ArrayBuffer(bin.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const hasNativeTransfer = (): boolean => transferPlugin() !== null

export const nativeTransfer = {
  async enqueueDownload(req: NativeTransferRequest): Promise<{ ok: boolean; jobId: string; handle: string; uri?: string } | null> {
    const p = transferPlugin()
    if (!p) return null
    await requestBackgroundNotificationPermission()
    return p.enqueueDownload(req)
  },
  async enqueueUpload(req: NativeTransferRequest): Promise<{ ok: boolean; jobId: string; handle: string; uri?: string } | null> {
    const p = transferPlugin()
    if (!p) return null
    await requestBackgroundNotificationPermission()
    return p.enqueueUpload(req)
  },
  /** 有界分块将 Blob 写入本空间原生上传暂存文件，支持 300+ MiB 录音不 OOM */
  async stageUploadBlob(space: string, bookId: string, handle: string, blob: Blob, isCancelled?: () => boolean, progress?: (done: number) => void): Promise<{ sizeBytes: number; handle: string; uri?: string } | null> {
    const p = transferPlugin()
    if (!p) return null
    const { sessionId } = await p.beginStageUpload({ space, bookId, handle, expectedSize: blob.size })
    try {
      progress?.(0)
      for (let offset = 0; offset < blob.size; offset += STAGE_CHUNK_BYTES) {
        if (isCancelled?.()) {
          await p.abortStageUpload({ space, sessionId })
          return null
        }
        const slice = new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + STAGE_CHUNK_BYTES)).arrayBuffer())
        const { writtenBytes } = await p.writeStageUploadChunk({ space, sessionId, base64: bytesToBase64(slice) })
        if (offset % (8 * STAGE_CHUNK_BYTES) === 0 || writtenBytes === blob.size) progress?.(writtenBytes)
      }
      const res = await p.commitStageUpload({ space, sessionId })
      return { sizeBytes: res.sizeBytes, handle: res.handle, uri: res.uri }
    } catch (e) {
      await p.abortStageUpload({ space, sessionId }).catch(() => undefined)
      throw e
    }
  },
  /** 有界分块从原生已下载文件读回 Blob，用于写入 contentStore */
  async readBookFileAsBlob(space: string, bookId: string, handle: string, mimeType = 'application/octet-stream'): Promise<Blob | null> {
    const p = transferPlugin()
    if (!p) return null
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let offset = 0
    for (;;) {
      const res = await p.readBookFileChunk({ space, bookId, handle, offset, length: STAGE_CHUNK_BYTES })
      if (!res?.exists) return null
      if (res.base64) chunks.push(base64ToBytes(res.base64))
      offset += res.readBytes ?? 0
      if (res.eof || !res.readBytes) break
    }
    return new Blob(chunks, { type: mimeType })
  },
  async pause(jobId: string, space = ''): Promise<void> {
    await transferPlugin()?.pause({ space, jobId })
  },
  async resume(jobId: string, space = ''): Promise<void> {
    await transferPlugin()?.resume({ space, jobId })
  },
  async cancel(jobId: string, space = ''): Promise<void> {
    await transferPlugin()?.cancel({ space, jobId })
  },
  async pauseSpace(space = ''): Promise<void> {
    await transferPlugin()?.pauseSpace({ space })
  },
  async getStatus(jobId: string, space = '', recoverDigest?: string): Promise<NativeTransferSummary | null> {
    const p = transferPlugin()
    if (!p) return null
    return p.getStatus({ space, jobId, ...(recoverDigest && { recoverDigest }) })
  },
  async listJobs(space?: string): Promise<NativeTransferSummary[]> {
    const p = transferPlugin()
    if (!p) return []
    return (await p.listJobs(space === undefined ? undefined : { space })).jobs ?? []
  },
  async listUnacked(space = ''): Promise<NativeTransferSummary[]> {
    const p = transferPlugin()
    if (!p) return []
    return (await p.listUnacked({ space })).jobs ?? []
  },
  async ack(jobId: string, space = ''): Promise<boolean> {
    const p = transferPlugin()
    if (!p) return false
    return Boolean((await p.ack({ space, jobId }))?.ok)
  },
  onEvent(fn: (ev: NativeTransferEvent) => void): () => void {
    const p = transferPlugin()
    if (!p) return () => undefined
    let disposed = false
    let handle: ListenerHandle | null = null
    try {
      void Promise.resolve(p.addListener('transferEvent', fn))
        .then((h) => {
          if (disposed) void h?.remove?.()
          else handle = h ?? null
        })
        .catch(() => undefined)
    } catch {
      // 忽略旧版容器监听异常
    }
    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  },
}
