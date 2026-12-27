import { bytesToBase64, isAndroidNative, type ListenerHandle } from './bridge.ts'

export interface NativePlayerQueue {
  space?: string
  books: {
    id: string
    title: string
    author: string
    cover: string
    files: string[]
  }[]
  sentences: { id: string; book: number; file: number; start: number; end: number }[]
  startAt: { sentence: number; offset: number }
}

export interface NativePlayerState {
  active?: boolean
  space?: string
  playbackSessionId?: number
  bookId: string | null
  sentenceIndex: number
  sentenceId: string | null
  position: number
  playing: boolean
  buffering?: boolean
  waitingGap: boolean
  ended?: boolean
  error?: string
  pauseReason?: string
  speed: number
  repeat: 'off' | 'sentence'
  gap: boolean
}

export interface NativePendingProgress {
  has: boolean
  space?: string
  bookId?: string
  sentenceIndex?: number
  sentenceId?: string
  positionMs?: number
  updatedAt?: number
}

export interface YuiBookPlayerPlugin {
  load(queue: NativePlayerQueue): Promise<{ ok: boolean; playbackSessionId?: number }>
  hasLocalAudio(options: { space?: string; bookId: string; fileKey: string; expectedSize?: number }): Promise<{ exists: boolean; uri?: string; sizeBytes?: number }>
  beginStageAudio(options: { space?: string; bookId: string; fileKey: string; expectedSize?: number; progressiveChunkSize?: number }): Promise<{ sessionId: string; uri?: string }>
  writeStageAudioChunk(options: { space?: string; sessionId: string; base64: string; offset?: number }): Promise<{ ok: boolean; writtenBytes: number; nextOffset?: number }>
  commitStageAudio(options: { space?: string; sessionId: string }): Promise<{ ok: boolean; uri: string; sizeBytes: number }>
  abortStageAudio(options: { space?: string; sessionId: string }): Promise<{ ok: boolean }>
  pruneAudioCache(options: { space?: string; bookId: string; keepKeys: string[] }): Promise<{ ok: boolean; evictedKeys?: string[] }>
  stageLocalAudio(options: { space?: string; bookId: string; fileKey: string; base64: string }): Promise<{ uri: string; sizeBytes?: number }>
  play(): Promise<{ ok: boolean }>
  pause(): Promise<{ ok: boolean }>
  stopSpace(options: { space?: string }): Promise<{ ok: boolean }>
  seek(options: { sentence: number; offset: number }): Promise<{ ok: boolean }>
  playOnly(options: { sentence: number }): Promise<{ ok: boolean }>
  setSpeed(options: { rate: number }): Promise<{ ok: boolean }>
  setRepeat(options: { mode: 'off' | 'sentence' }): Promise<{ ok: boolean }>
  setGap(options: { on: boolean }): Promise<{ ok: boolean }>
  getState(): Promise<NativePlayerState>
  getPendingProgress(options?: { space?: string }): Promise<NativePendingProgress>
  clearPendingProgress(options?: { space?: string; expectedUpdatedAt?: number }): Promise<{ ok: boolean; cleared?: boolean }>
  addListener(eventName: 'playerState', listener: (state: NativePlayerState) => void): ListenerHandle | Promise<ListenerHandle>
}

function playerPlugin(): YuiBookPlayerPlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookPlayer?: YuiBookPlayerPlugin } } }).Capacitor?.Plugins?.YuiBookPlayer ?? null
}

const AUDIO_CHUNK_BYTES = 512 * 1024
// 暂停或跳句时保留当前录音的复制进度，换录音则停止旧任务。
let preparing: { space: string; bookId: string; fileKey: string; uri: string } | undefined

export const hasNativePlayer = (): boolean => playerPlugin() !== null

export const nativePlayer = {
  async load(queue: NativePlayerQueue): Promise<{ ok: boolean; playbackSessionId?: number }> {
    const p = playerPlugin()
    if (!p) return { ok: false }
    return p.load(queue)
  },
  async hasLocalAudio(options: { space?: string; bookId: string; fileKey: string; expectedSize?: number }): Promise<string | null> {
    const p = playerPlugin()
    if (!p) return null
    if (preparing?.space === (options.space ?? '') && preparing.bookId === options.bookId && preparing.fileKey === options.fileKey) return preparing.uri
    const res = await p.hasLocalAudio(options)
    return res?.exists && res.uri ? res.uri : null
  },
  /** 有界分块将大录音 Blob 原子写入原生沙箱缓存；取消时自动清理临时文件 */
  async stageAudioBlob(options: { space?: string; bookId: string; fileKey: string; blob: Blob; progressive?: boolean }, isCancelled?: () => boolean): Promise<string | null> {
    const p = playerPlugin()
    if (!p) return null
    const space = options.space ?? ''
    const { bookId, fileKey, blob, progressive } = options
    const existing = await nativePlayer.hasLocalAudio({ space, bookId, fileKey, expectedSize: blob.size })
    if (existing) return existing
    if (isCancelled?.()) return null

    // 小片段（<= 1 MiB）直接单次原子落盘
    if (options.blob.size <= 1024 * 1024) {
      const bytes = new Uint8Array(await options.blob.arrayBuffer())
      if (isCancelled?.()) return null
      const res = await p.stageLocalAudio({ space, bookId: options.bookId, fileKey: options.fileKey, base64: bytesToBase64(bytes) })
      return res?.uri ?? null
    }

    const { sessionId, uri } = await p.beginStageAudio({ space, bookId, fileKey, expectedSize: blob.size, ...(progressive && { progressiveChunkSize: AUDIO_CHUNK_BYTES }) })
    const stream = progressive && uri ? { space, bookId, fileKey, uri } : null
    if (stream) preparing = stream
    const cancelled = () => (stream ? preparing !== stream : isCancelled?.())
    const copy = async () => {
      let committed = false
      try {
        let offset = 0
        while (offset >= 0 && offset < blob.size) {
          if (cancelled()) return null
          const slice = new Uint8Array(await blob.slice(offset, offset + AUDIO_CHUNK_BYTES).arrayBuffer())
          const result = await p.writeStageAudioChunk({ space, sessionId, offset, base64: bytesToBase64(slice) })
          offset = result.nextOffset ?? offset + slice.length
        }
        if (cancelled()) return null
        const result = await p.commitStageAudio({ space, sessionId })
        committed = result.ok
        return result.uri
      } finally {
        if (stream && preparing === stream) preparing = undefined
        if (!committed) await p.abortStageAudio({ space, sessionId }).catch(() => undefined)
      }
    }
    if (!stream) return copy()
    // 读取失败时 abort 唤醒 Media3，走播放器本身的错误通道。
    void copy().catch(() => undefined)
    return stream.uri
  },
  async pruneAudioCache(space: string, bookId: string, keepKeys: string[]): Promise<string[]> {
    const res = await playerPlugin()?.pruneAudioCache({ space, bookId, keepKeys })
    return res?.evictedKeys ?? []
  },
  async stageLocalAudio(options: { space?: string; bookId: string; fileKey: string; base64: string }): Promise<string | null> {
    const p = playerPlugin()
    if (!p) return null
    const res = await p.stageLocalAudio(options)
    return res?.uri ?? null
  },
  async play(): Promise<void> {
    await playerPlugin()?.play()
  },
  async pause(): Promise<void> {
    await playerPlugin()?.pause()
  },
  async stopSpace(space = ''): Promise<void> {
    if (preparing?.space === space) preparing = undefined
    await playerPlugin()?.stopSpace({ space })
  },
  async seek(sentence: number, offset = 0): Promise<void> {
    await playerPlugin()?.seek({ sentence, offset })
  },
  async playOnly(sentence: number): Promise<void> {
    await playerPlugin()?.playOnly({ sentence })
  },
  async setSpeed(rate: number): Promise<void> {
    await playerPlugin()?.setSpeed({ rate })
  },
  async setRepeat(mode: 'off' | 'sentence'): Promise<void> {
    await playerPlugin()?.setRepeat({ mode })
  },
  async setGap(on: boolean): Promise<void> {
    await playerPlugin()?.setGap({ on })
  },
  async getState(): Promise<NativePlayerState | null> {
    const p = playerPlugin()
    if (!p) return null
    return p.getState()
  },
  async getPendingProgress(space = ''): Promise<NativePendingProgress | null> {
    const p = playerPlugin()
    if (!p) return null
    const res = await p.getPendingProgress({ space })
    return res?.has ? res : null
  },
  async clearPendingProgress(space = '', expectedUpdatedAt = 0): Promise<boolean> {
    const p = playerPlugin()
    if (!p) return false
    const res = await p.clearPendingProgress({ space, expectedUpdatedAt })
    return Boolean(res?.cleared ?? res?.ok)
  },
  onChange(fn: (state: NativePlayerState) => void): () => void {
    const p = playerPlugin()
    if (!p) return () => undefined
    let disposed = false
    let handle: ListenerHandle | null = null
    try {
      void Promise.resolve(p.addListener('playerState', fn))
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
