import { isAndroidNative, type ListenerHandle } from './bridge.ts'
import { requestBackgroundNotificationPermission } from './notify.ts'

export interface NativeAiBatchItem {
  itemId: string
  service: 'openrouter' | 'deepgram'
  operation: 'chat' | 'speech' | 'listen'
  query?: string
  contentType?: string
  body?: string
  bodyBase64?: string
  stagedBodyHandle?: string
  isBinary?: boolean
  inputDigest?: string
}

export interface NativeAiBatchRequest {
  space?: string
  jobId: string
  kind: 'explain' | 'speech' | 'align'
  bookId: string
  title: string
  progressBase?: number
  concurrency?: number
  inputDigest?: string
  debugBaseUrl?: string
  items: NativeAiBatchItem[]
}

export type NativeAiState = 'pending' | 'running' | 'waiting_network' | 'paused_user' | 'paused_timeout' | 'done' | 'failed' | 'cancelled'

export interface NativeAiActivity {
  sending?: number
  waiting?: number
  retryAt?: number
}

export interface NativeAiQueueEvent extends NativeAiActivity {
  jobId: string
  bookId: string
  kind: 'explain' | 'speech' | 'align'
  state: NativeAiState
  done: number
  failed: number
  total: number
  reason: string
  space?: string
}

export interface NativeAiBatchStatus extends NativeAiActivity {
  exists: boolean
  jobId?: string
  bookId?: string
  kind?: string
  status?: NativeAiState
  errorReason?: string
  done?: number
  failed?: number
  total?: number
  space?: string
  inputDigest?: string
  itemIds?: string[]
}

export interface NativeAiUnackedSummary {
  jobId: string
  bookId: string
  kind: string
  status: NativeAiState
  errorReason: string
  done: number
  failed: number
  total: number
  space?: string
  inputDigest?: string
  itemIds?: string[]
}

export interface NativeAiItemResult {
  ready: boolean
  failed?: boolean
  error?: string
  itemId?: string
  text?: string
  base64?: string
  /** 回答里写的声音格式和请求编号。安卓不给 */
  type?: string
  id?: string
}

export interface YuiBookAiQueuePlugin {
  beginStageAiBody(options: { space?: string; handle: string; expectedSize?: number }): Promise<{ sessionId: string; handle: string }>
  writeStageAiBodyChunk(options: { space?: string; sessionId: string; base64: string }): Promise<{ ok: boolean; writtenBytes: number }>
  commitStageAiBody(options: { space?: string; sessionId: string }): Promise<{ ok: boolean; handle: string; sizeBytes: number }>
  abortStageAiBody(options: { space?: string; sessionId: string }): Promise<{ ok: boolean }>
  enqueueBatch(req: NativeAiBatchRequest): Promise<{ ok: boolean; jobId: string; total: number }>
  pause(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  pauseSpace(options: { space?: string }): Promise<{ ok: boolean }>
  resume(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  cancel(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  getStatus(options: { space?: string; jobId: string }): Promise<NativeAiBatchStatus>
  listJobs(options?: { space?: string }): Promise<{ jobs: NativeAiUnackedSummary[] }>
  listUnacked(options?: { space?: string }): Promise<{ jobs: NativeAiUnackedSummary[] }>
  ack(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  readResult(options: { space?: string; jobId: string; itemId: string }): Promise<NativeAiItemResult>
  dropBatch(options: { space?: string; jobId: string }): Promise<{ ok: boolean }>
  addListener(eventName: 'aiQueueEvent', listener: (event: NativeAiQueueEvent) => void): ListenerHandle | Promise<ListenerHandle>
}

function aiQueuePlugin(): YuiBookAiQueuePlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookAiQueue?: YuiBookAiQueuePlugin } } }).Capacitor?.Plugins?.YuiBookAiQueue ?? null
}

export const hasNativeAiQueue = (): boolean => aiQueuePlugin() !== null

const AI_STAGE_CHUNK_BYTES = 512 * 1024

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export const nativeAiQueue = {
  /** 有界分块将音频分片写入本空间原生暂存目录，供对齐识别队列按受限句柄引用，避免整段 Base64 过桥 */
  async stageBodyBlob(space: string, handle: string, blob: Blob, isCancelled?: () => boolean): Promise<{ handle: string; sizeBytes: number } | null> {
    const p = aiQueuePlugin()
    if (!p) return null
    const { sessionId } = await p.beginStageAiBody({ space, handle, expectedSize: blob.size })
    try {
      for (let offset = 0; offset < blob.size; offset += AI_STAGE_CHUNK_BYTES) {
        if (isCancelled?.()) {
          await p.abortStageAiBody({ space, sessionId })
          return null
        }
        const slice = new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + AI_STAGE_CHUNK_BYTES)).arrayBuffer())
        await p.writeStageAiBodyChunk({ space, sessionId, base64: bytesToBase64(slice) })
      }
      if (isCancelled?.()) {
        await p.abortStageAiBody({ space, sessionId })
        return null
      }
      const res = await p.commitStageAiBody({ space, sessionId })
      return { handle: res.handle, sizeBytes: res.sizeBytes }
    } catch (e) {
      await p.abortStageAiBody({ space, sessionId }).catch(() => undefined)
      throw e
    }
  },
  async enqueueBatch(req: NativeAiBatchRequest): Promise<{ ok: boolean; jobId: string; total: number } | null> {
    const p = aiQueuePlugin()
    if (!p) return null
    await requestBackgroundNotificationPermission()
    return p.enqueueBatch(req)
  },
  async pause(jobId: string, space = ''): Promise<void> {
    await aiQueuePlugin()?.pause({ space, jobId })
  },
  async pauseSpace(space = ''): Promise<void> {
    await aiQueuePlugin()?.pauseSpace({ space })
  },
  async resume(jobId: string, space = ''): Promise<void> {
    await aiQueuePlugin()?.resume({ space, jobId })
  },
  async cancel(jobId: string, space = ''): Promise<void> {
    await aiQueuePlugin()?.cancel({ space, jobId })
  },
  async getStatus(jobId: string, space = ''): Promise<NativeAiBatchStatus | null> {
    const p = aiQueuePlugin()
    if (!p) return null
    return p.getStatus({ space, jobId })
  },
  async listJobs(space = ''): Promise<NativeAiUnackedSummary[]> {
    const p = aiQueuePlugin()
    if (!p) return []
    return (await p.listJobs({ space })).jobs ?? []
  },
  async listUnacked(space = ''): Promise<NativeAiUnackedSummary[]> {
    const p = aiQueuePlugin()
    if (!p) return []
    return (await p.listUnacked({ space })).jobs ?? []
  },
  async ack(jobId: string, space = ''): Promise<boolean> {
    const p = aiQueuePlugin()
    if (!p) return false
    return Boolean((await p.ack({ space, jobId }))?.ok)
  },
  async readResult(jobId: string, itemId: string, space = ''): Promise<NativeAiItemResult | null> {
    const p = aiQueuePlugin()
    if (!p) return null
    return p.readResult({ space, jobId, itemId })
  },
  async dropBatch(jobId: string, space = ''): Promise<void> {
    await aiQueuePlugin()?.dropBatch({ space, jobId })
  },
  onEvent(fn: (ev: NativeAiQueueEvent) => void): () => void {
    const p = aiQueuePlugin()
    if (!p) return () => undefined
    let disposed = false
    let handle: ListenerHandle | null = null
    try {
      void Promise.resolve(p.addListener('aiQueueEvent', fn))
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
