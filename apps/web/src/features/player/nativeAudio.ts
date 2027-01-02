import { type Book, dataStore, getData, run, SPACE, setProgress, soundTable, useSettings } from '../../data/index.ts'
import { openSound } from '../../engine/align/cut/index.ts'
import { sentencePrefix } from '../../engine/speech/index.ts'
import { type AudioPlayer, type AudioPlayMeta, createAudio, deviceKind, hasNativePlayer, type NativePlaybackSyncState, nativePlayer } from '../../platform/index.ts'

const safeSegment = (raw: string, max = 36): string => raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, max) || 'audio'

function shortDigest(raw: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

/**
 * 以空间、书、音频类别、真实文件标识与版本构造带哈希防碰撞的不可变句柄，
 * 即使长路径截断也不会产生文件名冲突，杜绝同书多片段覆写串音。
 */
export function buildAudioHandle(space: string, bookId: string, category: 'recording' | 'ai' | 'chapter', fileId: string, version: string | number): string {
  const hash = shortDigest(`${space}\0${bookId}\0${category}\0${fileId}\0${version}`)
  return `${safeSegment(space || 'guest', 16)}_${safeSegment(bookId, 24)}_${category}_${safeSegment(fileId, 24)}_${hash}.bin`
}

export interface NativeQueueSentence {
  id: string
  book: number
  file: number
  start: number
  end: number
}

function buildRecordingSentences(book: Book | undefined, fallbackStart: number, meta?: AudioPlayMeta): NativeQueueSentence[] {
  const r = book?.recording
  if (book && r && book.ids.length > 0 && meta?.category !== 'ai') {
    return book.ids.map((id, i) => ({
      id,
      book: 0,
      file: 0,
      start: r.starts[i] ?? 0,
      end: r.stops[i] ?? r.duration,
    }))
  }
  const sid = meta?.sentenceId ?? (book && meta?.sentenceIndex !== undefined ? (book.ids[meta.sentenceIndex] ?? `clip-${meta.sentenceIndex}`) : 'clip-0')
  const end = meta?.endAt && meta.endAt > fallbackStart ? meta.endAt : Math.max(3600, fallbackStart + 3600)
  return [{ id: sid, book: 0, file: 0, start: Math.max(0, fallbackStart), end }]
}

function locateSentence(sentences: { id: string; start: number; end: number }[], atSeconds: number, preferredId?: string, preferredIndex?: number): { sentence: number; offset: number } {
  if (preferredId) {
    const byId = sentences.findIndex((s) => s.id === preferredId)
    if (byId >= 0) {
      const s = sentences[byId]
      return { sentence: byId, offset: s ? Math.max(0, atSeconds - s.start) : 0 }
    }
  }
  if (preferredIndex !== undefined && preferredIndex >= 0 && preferredIndex < sentences.length) {
    const s = sentences[preferredIndex]
    if (s && atSeconds >= s.start - 0.05 && atSeconds <= s.end + 0.05) {
      return { sentence: preferredIndex, offset: Math.max(0, atSeconds - s.start) }
    }
  }
  let idx = sentences.findIndex((s) => atSeconds >= s.start && atSeconds < s.end)
  if (idx < 0) {
    for (let i = sentences.length - 1; i >= 0; i--) {
      if ((sentences[i]?.start ?? 0) <= atSeconds) {
        idx = i
        break
      }
    }
  }
  if (idx < 0) idx = 0
  const start = sentences[idx]?.start ?? 0
  return { sentence: idx, offset: Math.max(0, atSeconds - start) }
}

/**
 * 比较待合并的后台进度与当前空间 RxDB 有效进度时间：
 * 仅当后台进度严格更新时返回 'apply'，本地更新或相同返回 'skip'，书未加载时返回 'defer'。
 */
export function decidePendingProgressMerge(pending: { bookId: string; sentenceId: string; updatedAt: number }, localBookLoaded: boolean, localEffectiveAt: number): 'apply' | 'skip' | 'defer' {
  if (!localBookLoaded) return 'defer'
  if (pending.updatedAt <= 0 || pending.updatedAt <= localEffectiveAt) return 'skip'
  return 'apply'
}

/**
 * 在 Android APK 环境下，用 Media3 YuiBookPlaybackService 作为统一播放与发声引擎；
 * 在普通浏览器与 iPad 下回退为标准 <audio>。
 */
export function createPlatformAudio(currentBookId: () => string | null, localRecording: (url: string) => Blob | undefined, online?: (url: string) => Promise<string | null>): AudioPlayer {
  if (!hasNativePlayer()) return createAudio(localRecording, online, openSound)

  let position = 0
  let ended = false
  let loadedSource: string | null = null
  let activeSessionId = 0
  let requestSeq = 0
  let loadedSentences: NativeQueueSentence[] = []
  let activeQueueKeys: string[] = []
  const stagedUris = new Map<string, string>()
  const timeListeners = new Set<() => void>()
  const brokenListeners = new Set<(cause?: unknown) => void>()
  const syncListeners = new Set<(state: NativePlaybackSyncState) => void>()

  const dispatchNativeState = (state: { space?: string; playbackSessionId?: number; bookId: string | null; sentenceIndex: number; sentenceId: string | null; position: number; playing: boolean; buffering?: boolean; waitingGap: boolean; ended?: boolean; error?: string; pauseReason?: string }) => {
    if (state.space !== undefined && state.space !== SPACE) return
    if (activeSessionId > 0 && state.playbackSessionId && state.playbackSessionId < activeSessionId) return
    position = state.position
    ended = Boolean(state.ended)
    if (state.error) {
      loadedSource = null
      for (const listener of brokenListeners) listener(new Error(state.error))
    }
    const snapshot: NativePlaybackSyncState = {
      bookId: state.bookId,
      sentenceIndex: state.sentenceIndex,
      sentenceId: state.sentenceId,
      position: state.position,
      playing: state.playing,
      buffering: state.buffering,
      waitingGap: state.waitingGap,
      ended: Boolean(state.ended),
      error: state.error,
      pauseReason: state.pauseReason,
    }
    for (const listener of syncListeners) listener(snapshot)
    for (const listener of timeListeners) listener()
  }

  nativePlayer.onChange(dispatchNativeState)

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void nativePlayer.getState().then((st) => {
          if (st?.active) dispatchNativeState(st)
        })
      }
    })
  }

  /** 淘汰缓存后同步失效 JS 侧 stagedUris，防止 A→B→A 播放到已删文件 */
  function forgetEvicted(evictedKeys: readonly string[]) {
    if (!evictedKeys.length) return
    const set = new Set(evictedKeys)
    for (const key of [...stagedUris.keys()]) {
      const fileKey = key.split('|')[0] ?? ''
      if (set.has(fileKey)) stagedUris.delete(key)
    }
  }

  async function stageBlobWithVerify(bookId: string, fileKey: string, urlOrBlob: string | Blob, mySeq: number, progressive = false): Promise<string> {
    if (typeof urlOrBlob === 'string' && !urlOrBlob.startsWith('blob:')) return urlOrBlob
    const cacheKey = `${fileKey}|${typeof urlOrBlob === 'string' ? urlOrBlob : 'blob'}`
    const cached = stagedUris.get(cacheKey)
    if (cached) {
      // 复核原生文件是否仍存在，避免被清理后误用悬空 URI
      const stillThere = await nativePlayer.hasLocalAudio({ space: SPACE, bookId, fileKey })
      if (stillThere) return stillThere
      stagedUris.delete(cacheKey)
    }

    const blob = typeof urlOrBlob === 'string' ? (localRecording(urlOrBlob) ?? (await (await fetch(urlOrBlob)).blob())) : urlOrBlob
    if (mySeq !== requestSeq) throw new Error('player.stale')

    const staged = await nativePlayer.stageAudioBlob({ space: SPACE, bookId, fileKey, blob, progressive }, () => mySeq !== requestSeq)
    if (mySeq !== requestSeq) throw new Error('player.stale')
    if (!staged) throw new Error('player.blocked')

    stagedUris.set(cacheKey, staged)
    return staged
  }

  /**
   * 为 AI 连续朗读构造完整有序队列（已合成整章按声音表取全章句子；分散片段构造多文件队列），
   * 保证从非首句开始、后台锁屏与跨文件连续推进不中断、不跳回首句。
   */
  async function buildAiQueue(book: Book, startUrl: string, from: number, meta: AudioPlayMeta, mySeq: number): Promise<{ files: string[]; fileKeys: string[]; sentences: NativeQueueSentence[] }> {
    const startId = meta.sentenceId ?? (meta.sentenceIndex !== undefined ? book.ids[meta.sentenceIndex] : undefined)
    const fileId = meta.fileId ?? startUrl
    const version = meta.version ?? 'v1'

    // 1. 若当前文件是已合成的多句章节音频，直接从 soundTable.inFile 构造完整有序句表
    if (meta.fileId) {
      const inSameFile = await soundTable.inFile(meta.fileId)
      if (mySeq !== requestSeq) throw new Error('player.stale')
      if (inSameFile.length > 1) {
        const fileKey = buildAudioHandle(SPACE, book.id, 'chapter', meta.fileId, version)
        const uri = await stageBlobWithVerify(book.id, fileKey, startUrl, mySeq)
        const ordered = [...inSameFile].sort((a, b) => a.from - b.from)
        const sentences: NativeQueueSentence[] = ordered.map((row) => ({
          id: row.key.split('/').at(-1) ?? row.key,
          book: 0,
          file: 0,
          start: row.from,
          end: row.to,
        }))
        return { files: [uri], fileKeys: [fileKey], sentences }
      }
    }

    // 2. 分散片段：收集当前书同声音下从当前句往后已落盘的连续句子，构造多文件队列（最多预载 12 句防内存暴涨）
    const voice = book.record.speech?.voice ?? useSettings.getState().voice
    const prefix = sentencePrefix(book.id, voice)
    const allRows = await soundTable.under(prefix)
    if (mySeq !== requestSeq) throw new Error('player.stale')
    const bySentenceId = new Map(allRows.filter((r) => r.file && r.to > r.from).map((r) => [r.key.split('/').at(-1) ?? '', r]))
    const startBookIdx = startId ? book.indexOf(startId) : (meta.sentenceIndex ?? 0)
    const files: string[] = []
    const fileKeys: string[] = []
    const fileToIndex = new Map<string, number>()
    const sentences: NativeQueueSentence[] = []

    const startFileKey = buildAudioHandle(SPACE, book.id, 'ai', fileId, version)
    const startUri = await stageBlobWithVerify(book.id, startFileKey, startUrl, mySeq)
    files.push(startUri)
    fileKeys.push(startFileKey)
    fileToIndex.set(fileId, 0)

    if (startBookIdx >= 0 && bySentenceId.size > 0) {
      for (let i = startBookIdx; i < book.ids.length && sentences.length < 12; i++) {
        const sid = book.ids[i]
        if (!sid) continue
        const row = bySentenceId.get(sid)
        if (!row) {
          if (i === startBookIdx) {
            sentences.push({ id: sid, book: 0, file: 0, start: Math.max(0, from), end: meta.endAt && meta.endAt > from ? meta.endAt : from + 5 })
          }
          break
        }
        let fIdx = fileToIndex.get(row.file)
        if (fIdx === undefined) {
          const blob = await soundTable.sound(row.file)
          if (mySeq !== requestSeq) throw new Error('player.stale')
          if (!blob) break
          const fk = buildAudioHandle(SPACE, book.id, 'ai', row.file, row.madeAt)
          const u = await stageBlobWithVerify(book.id, fk, blob, mySeq)
          fIdx = files.length
          files.push(u)
          fileKeys.push(fk)
          fileToIndex.set(row.file, fIdx)
        }
        sentences.push({ id: sid, book: 0, file: fIdx, start: row.from, end: row.to })
      }
    }
    if (sentences.length === 0) {
      sentences.push({ id: startId ?? 'clip-0', book: 0, file: 0, start: Math.max(0, from), end: meta.endAt && meta.endAt > from ? meta.endAt : from + 5 })
    }
    return { files, fileKeys, sentences }
  }

  return {
    isNativeTimeline: true,
    hold() {
      // Android 原生播放器无需静音占位
    },
    async play(url, from, rate, meta) {
      const mySeq = ++requestSeq
      try {
        const bookId = meta?.isClip ? null : currentBookId()
        const book = bookId ? getData().library.book(bookId) : undefined
        let files: string[]
        let fileKeys: string[]
        let sentences: NativeQueueSentence[]

        if (meta?.category === 'ai' && !meta.isClip && book) {
          ;({ files, fileKeys, sentences } = await buildAiQueue(book, url, from, meta, mySeq))
        } else {
          const ownerBookId = book?.id ?? 'local'
          const category = meta?.category ?? 'recording'
          const fileId = meta?.fileId ?? book?.recording?.audio?.id ?? url
          const version = meta?.version ?? book?.recording?.audio?.file ?? 'v1'
          const fileKey = buildAudioHandle(SPACE, ownerBookId, category, fileId, version)
          const uri = await stageBlobWithVerify(ownerBookId, fileKey, url, mySeq, category === 'recording' && !meta?.isClip)
          files = [uri]
          fileKeys = [fileKey]
          sentences = buildRecordingSentences(meta?.isClip ? undefined : book, from, meta)
        }
        if (mySeq !== requestSeq) return

        const queueVersion = shortDigest(`${files.join('|')}#${sentences.length}#${sentences[0]?.id ?? ''}#${sentences.at(-1)?.id ?? ''}`)
        const sourceKey = `${SPACE}|${book?.id ?? '__clip__'}|${queueVersion}`
        const targetSentenceId = meta?.sentenceId ?? (book && meta?.sentenceIndex !== undefined ? book.ids[meta.sentenceIndex] : undefined)
        const startAt = locateSentence(sentences, from, targetSentenceId, meta?.sentenceIndex)

        // 校对后句数和文件都不变，原生队列也必须使用新的起止时间。
        if (loadedSource !== sourceKey || sentences.some((cue, i) => cue.start !== loadedSentences[i]?.start || cue.end !== loadedSentences[i]?.end || cue.id !== loadedSentences[i]?.id)) {
          const loadRes = await nativePlayer.load({
            space: SPACE,
            books: [
              {
                id: meta?.isClip ? '__clip__' : (book?.id ?? 'audio'),
                title: book?.record.title ?? 'YuiBook',
                author: book?.record.author ?? '',
                cover: '',
                files,
              },
            ],
            sentences,
            startAt,
          })
          if (mySeq !== requestSeq) return
          if (!loadRes.ok) throw new Error('player.blocked')
          loadedSource = sourceKey
          loadedSentences = sentences
          activeQueueKeys = fileKeys
          if (loadRes.playbackSessionId) activeSessionId = loadRes.playbackSessionId
          if (book?.id) {
            void nativePlayer.pruneAudioCache(SPACE, book.id, activeQueueKeys).then(forgetEvicted)
          }
        } else if (!meta?.playOnly) {
          await nativePlayer.seek(startAt.sentence, startAt.offset)
          if (mySeq !== requestSeq) return
        }

        const { loop, gap } = useSettings.getState()
        await nativePlayer.setSpeed(rate)
        await nativePlayer.setRepeat(meta?.isClip ? 'off' : loop ? 'sentence' : 'off')
        await nativePlayer.setGap(meta?.isClip ? false : gap)
        if (mySeq !== requestSeq) return

        position = from
        ended = false
        if (meta?.playOnly || meta?.isClip) {
          await nativePlayer.playOnly(startAt.sentence)
        } else {
          await nativePlayer.play()
        }
      } catch (cause) {
        if (cause instanceof Error && cause.message === 'player.stale') return
        for (const listener of brokenListeners) listener(cause)
        throw cause
      }
    },
    resume() {
      void nativePlayer.play()
    },
    pause() {
      requestSeq++
      void nativePlayer.pause()
    },
    seek(at) {
      position = at
      const target = locateSentence(loadedSentences, at)
      void nativePlayer.seek(target.sentence, target.offset)
    },
    setRate(rate) {
      void nativePlayer.setSpeed(rate)
    },
    time: () => position,
    ended: () => ended,
    onTime: (listener) => {
      timeListeners.add(listener)
    },
    onBroken: (listener) => {
      brokenListeners.add(listener)
    },
    onNativeSync: (listener) => {
      syncListeners.add(listener)
      return () => {
        syncListeners.delete(listener)
      }
    },
  }
}

/** 同步原生播放选项（单句循环 / 跟读停顿） */
export function syncNativePlaybackOptions(loop: boolean, gap: boolean): void {
  if (!hasNativePlayer()) return
  void nativePlayer.setRepeat(loop ? 'sentence' : 'off')
  void nativePlayer.setGap(gap)
}

/**
 * 启动或切回前台时，按时间戳比较把后台锁屏播放持久化的进度合并回当前空间的 RxDB：
 * - 比较同一空间、同一本书的有效阅读时间（readAt/updatedAt），保留较新的一方，不让旧后台进度覆盖其他设备的新进度
 * - 书未加载时暂存待处理，不提前清理
 * - 落库确认后按读取时的 updatedAt 条件清理，避免清掉并发新产生的进度
 */
export async function syncPendingNativeProgress(): Promise<void> {
  if (!hasNativePlayer()) return
  const pending = await nativePlayer.getPendingProgress(SPACE)
  if (!pending?.bookId || !pending.sentenceId) return
  if (pending.space !== undefined && pending.space !== SPACE) return

  const data = getData()
  const book = data.library.book(pending.bookId)
  const loaded = Boolean(book?.ids.includes(pending.sentenceId))
  const curProgress = data.records.progress.get(pending.bookId)
  const localEffectiveAt = curProgress?.readAt ?? curProgress?.updatedAt ?? 0
  const pendingAt = pending.updatedAt ?? 0

  const decision = decidePendingProgressMerge({ bookId: pending.bookId, sentenceId: pending.sentenceId, updatedAt: pendingAt }, loaded, localEffectiveAt)
  if (decision === 'defer') return
  if (decision === 'apply') {
    run(setProgress({ bookId: pending.bookId, sentenceId: pending.sentenceId, on: deviceKind(), at: pendingAt }))
    await dataStore.confirmed()
  }
  await nativePlayer.clearPendingProgress(SPACE, pendingAt)
}
