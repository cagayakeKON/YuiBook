import type { HeardPack } from '@yuibook/shared'
import type { Spent, What } from '../../data/index.ts'
import { type NativeHandoffRecord, usageDedupKey } from './types.ts'

export interface AlignConsumeDeps {
  space: string
  readResult(jobId: string, itemId: string, space: string): Promise<{ ready: boolean; failed?: boolean; error?: string; text?: string } | null>
  saveHandoff(rec: NativeHandoffRecord): Promise<void>
  putAlignPack(path: string, pack: HeardPack): Promise<void>
  addUsage(what: What, spent: Partial<Spent>, dedupKey: string): Promise<void>
  now: () => number
}

export interface AlignConsumeOutcome {
  consumed: number
  failedItems: number
  retryableItems: number
  allSettled: boolean
}

/** 逐片消费 Deepgram 识别结果并写入 HeardPack，事务级用量去重 */
export async function consumeAlignItems(jobId: string, status: string, handoff: NativeHandoffRecord, deps: AlignConsumeDeps): Promise<AlignConsumeOutcome> {
  const items = handoff.alignItems ?? []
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
        // ignore
      }
      failedItems++
      handoff.itemStates[meta.itemId] = permanent ? 'permanent_failed' : 'retryable_failed'
      if (!permanent) retryableItems++
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    if (!res.ready || !res.text) {
      if (status === 'cancelled') {
        handoff.itemStates[meta.itemId] = 'cancelled'
        handoff.updatedAt = deps.now()
        await deps.saveHandoff(handoff)
      } else {
        retryableItems++
      }
      continue
    }

    let parsed: { metadata?: { request_id?: string }; results?: { channels?: { alternatives?: { words?: { word: string; punctuated_word?: string; start: number; end: number }[] }[] }[] } }
    try {
      parsed = JSON.parse(res.text) as typeof parsed
    } catch {
      failedItems++
      retryableItems++
      handoff.itemStates[meta.itemId] = 'retryable_failed'
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    const rawWords = parsed.results?.channels?.[0]?.alternatives?.[0]?.words ?? []
    const round = (n: number) => Math.round((n + meta.at) * 1000) / 1000
    const pack: HeardPack = {
      version: 1,
      from: meta.from,
      to: meta.to,
      model: meta.model,
      words: rawWords.map((w) => [w.punctuated_word || w.word, round(w.start), round(w.end)]),
      pauses: [],
    }
    await deps.putAlignPack(meta.path, pack)
    const dedupKey = usageDedupKey(deps.space, jobId, handoff.inputDigest, meta.itemId, parsed.metadata?.request_id)
    await deps.addUsage({ use: 'hear', model: meta.model, bookId: handoff.bookId }, { requests: 1, seconds: meta.to - meta.from }, dedupKey)

    consumedSet.add(meta.itemId)
    handoff.consumedItems = [...consumedSet]
    handoff.itemStates[meta.itemId] = 'saved'
    handoff.updatedAt = deps.now()
    await deps.saveHandoff(handoff)
    newlyConsumed++
  }

  const allSettled = items.every((m) => {
    const st = handoff.itemStates[m.itemId]
    return st === 'saved' || st === 'permanent_failed' || st === 'cancelled'
  })
  return { consumed: newlyConsumed, failedItems, retryableItems, allSettled }
}
