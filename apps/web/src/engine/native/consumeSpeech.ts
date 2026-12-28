import type { SoundRow, Spent, What } from '../../data/index.ts'
import { speechFolder } from '../speech/key.ts'
import { base64ToUint8, type NativeHandoffRecord, type SerializableSpeechItem, usageDedupKey } from './types.ts'

export interface SpeechConsumeDeps {
  space: string
  readResult(jobId: string, itemId: string, space: string): Promise<{ ready: boolean; failed?: boolean; error?: string; base64?: string; type?: string; id?: string } | null>
  saveHandoff(rec: NativeHandoffRecord): Promise<void>
  putSingleSound(row: SoundRow, bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<void>
  putChapterSound(file: string, mimeType: string, data: Uint8Array<ArrayBuffer> | Blob, rows: readonly SoundRow[]): Promise<void>
  concatChapterAudio?(space: string, aiJobId: string, itemIds: string[], outputName: string): Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> | Blob; segments: { startMs: number; endMs: number }[] } | null>
  addUsage(what: What, spent: Partial<Spent>, dedupKey: string, unsettled?: { id: string; sound: string }): Promise<void>
  /** 没有原生转码时用。mp3 是 null 的是坏的：钱已经花了，声音不能用 */
  press?: ((bytes: Uint8Array<ArrayBuffer>, type: string, meta: SerializableSpeechItem) => Promise<{ mp3: Uint8Array<ArrayBuffer> | null; length: number; spent: Partial<Spent> }>) | undefined
  now: () => number
}

export interface SpeechConsumeOutcome {
  consumed: number
  failedItems: number
  retryableItems: number
  allSettled: boolean
}

function mimeForFormat(fmt: 'wav' | 'pcm' | 'mp3'): string {
  return fmt === 'wav' ? 'audio/wav' : fmt === 'mp3' ? 'audio/mpeg' : 'audio/pcm'
}

/**
 * 逐句耐久消费整章朗读批次结果：
 * - 每句一旦生成成功立即独立落盘并按事务去重记入用量，即使其余句 HTTP 400 或取消，绝不丢弃已付费成果
 * - 当整章所有项均已成功且支持原生拼接压缩时，调用 concatChapterAudio + putChapterSound 一次性写入单份 M4A 与批量索引
 * - 拼接失败不影响已保存的单句成果
 * - 只有每项都有明确终态（saved/permanent_failed/cancelled）时才允许 ack
 */
export async function consumeSpeechItems(jobId: string, status: string, handoff: NativeHandoffRecord, deps: SpeechConsumeDeps): Promise<SpeechConsumeOutcome> {
  const items = handoff.speechItems ?? []
  const consumedSet = new Set(handoff.consumedItems)
  handoff.itemStates ??= {}
  let newlyConsumed = 0
  let failedItems = 0
  let retryableItems = 0

  for (const meta of items) {
    const prevState = handoff.itemStates[meta.itemId]
    if (prevState === 'saved' || prevState === 'permanent_failed' || prevState === 'cancelled') continue

    const res = await deps.readResult(jobId, meta.itemId, deps.space)
    if (!res) {
      if (status === 'cancelled') {
        handoff.itemStates[meta.itemId] = 'cancelled'
        handoff.updatedAt = deps.now()
        await deps.saveHandoff(handoff)
      } else {
        retryableItems++
      }
      continue
    }

    if (res.failed) {
      let permanent = false
      try {
        const errObj = JSON.parse(res.error || '{}') as { httpStatus?: number }
        if (typeof errObj.httpStatus === 'number' && errObj.httpStatus >= 400 && errObj.httpStatus < 500 && errObj.httpStatus !== 408 && errObj.httpStatus !== 429) {
          permanent = true
        }
      } catch {
        // 非 JSON 错误按可重试处理
      }
      failedItems++
      handoff.itemStates[meta.itemId] = permanent ? 'permanent_failed' : 'retryable_failed'
      if (!permanent) retryableItems++
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    if (!res.ready || !res.base64) {
      if (status === 'cancelled') {
        handoff.itemStates[meta.itemId] = 'cancelled'
        handoff.updatedAt = deps.now()
        await deps.saveHandoff(handoff)
      } else {
        retryableItems++
      }
      continue
    }

    const bytes = base64ToUint8(res.base64)
    if (bytes.byteLength === 0) {
      failedItems++
      retryableItems++
      handoff.itemStates[meta.itemId] = 'retryable_failed'
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    const ext = meta.responseFormat === 'wav' ? 'wav' : meta.responseFormat === 'mp3' ? 'mp3' : 'pcm'
    const mimeType = mimeForFormat(meta.responseFormat)
    const now = deps.now()
    const dedupKey = usageDedupKey(deps.space, jobId, handoff.inputDigest, meta.itemId)
    const pressed = await deps.press?.(bytes, res.type || mimeType, meta)
    if (pressed) {
      const { mp3, length, spent } = pressed
      if (mp3) {
        const { input = 0, output = 0, cost = 0 } = spent
        await deps.putSingleSound({ key: meta.key, lang: meta.lang, voice: meta.voice, model: meta.model, text: meta.text, file: `${speechFolder(handoff.bookId, meta.voice)}/${meta.sentenceId}-${now.toString(36)}.mp3`, from: 0, to: length, input, output, cost, uses: 0, madeAt: now }, mp3, 'audio/mpeg')
        consumedSet.add(meta.itemId)
        handoff.consumedItems = [...consumedSet]
        newlyConsumed++
      } else failedItems++
      await deps.addUsage({ use: 'speech', model: meta.model, bookId: handoff.bookId }, spent, dedupKey, res.id ? { id: res.id, sound: meta.key } : undefined)
      handoff.itemStates[meta.itemId] = mp3 ? 'saved' : 'permanent_failed'
      handoff.updatedAt = now
      await deps.saveHandoff(handoff)
      continue
    }
    const singlePath = `${speechFolder(handoff.bookId, meta.voice)}/${meta.sentenceId}-${now.toString(36)}.${ext}`
    await deps.putSingleSound(
      {
        key: meta.key,
        lang: meta.lang,
        voice: meta.voice,
        model: meta.model,
        text: meta.text,
        file: singlePath,
        from: 0,
        to: Math.max(0.1, meta.seconds),
        input: 0,
        output: 0,
        cost: 0,
        uses: 0,
        madeAt: now,
      },
      bytes,
      mimeType,
    )
    await deps.addUsage({ use: 'speech', model: meta.model, bookId: handoff.bookId }, { requests: 1, seconds: meta.seconds }, dedupKey)

    consumedSet.add(meta.itemId)
    handoff.consumedItems = [...consumedSet]
    handoff.itemStates[meta.itemId] = 'saved'
    handoff.updatedAt = now
    await deps.saveHandoff(handoff)
    newlyConsumed++
  }

  // 当整章全部成功且可用原生拼接压缩时，合成为单份 M4A 并一次性批量更新索引（失败不破坏已保存单句）
  const allSaved = items.length > 0 && items.every((m) => handoff.itemStates[m.itemId] === 'saved')
  if (allSaved && handoff.chapterId && handoff.voice && deps.concatChapterAudio) {
    try {
      const outName = `${handoff.chapterId}-${deps.now().toString(36)}.m4a`
      const chapterPath = `${speechFolder(handoff.bookId, handoff.voice)}/${outName}`
      const transcoded = await deps.concatChapterAudio(
        deps.space,
        jobId,
        items.map((m) => m.itemId),
        outName,
      )
      if (transcoded && transcoded.segments.length === items.length) {
        const now = deps.now()
        const rows: SoundRow[] = items.map((meta, i) => {
          const seg = transcoded.segments[i]
          const from = seg ? seg.startMs / 1000 : 0
          const to = seg ? Math.max(from + 0.05, seg.endMs / 1000) : Math.max(0.1, meta.seconds)
          return {
            key: meta.key,
            lang: meta.lang,
            voice: meta.voice,
            model: meta.model,
            text: meta.text,
            file: chapterPath,
            from,
            to,
            input: 0,
            output: 0,
            cost: 0,
            uses: 0,
            madeAt: now,
          }
        })
        await deps.putChapterSound(chapterPath, transcoded.mimeType || 'audio/mp4', transcoded.data, rows)
      }
    } catch {
      // 拼接失败时已落盘的逐句声音完整保留，不丢失付费成果
    }
  }

  const allSettled = items.every((m) => {
    const st = handoff.itemStates[m.itemId]
    return st === 'saved' || st === 'permanent_failed' || st === 'cancelled'
  })
  return { consumed: newlyConsumed, failedItems, retryableItems, allSettled }
}
