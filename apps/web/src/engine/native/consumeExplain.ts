import type { ExplainRow, Spent, What } from '../../data/index.ts'
import { report } from '../../diagnostics.ts'
import { PROMPT } from '../explain/prompt.ts'
import { isBad, readExplained } from '../explain/read.ts'
import { simplify } from '../explain/simpler.ts'
import { type NativeHandoffRecord, toExplainBatch, usageDedupKey } from './types.ts'

export interface ExplainConsumeDeps {
  space: string
  readResult(jobId: string, itemId: string, space: string): Promise<{ ready: boolean; failed?: boolean; error?: string; text?: string } | null>
  saveHandoff(rec: NativeHandoffRecord): Promise<void>
  putExplains(rows: ExplainRow[]): Promise<void>
  addUsage(what: What, spent: Partial<Spent>, dedupKey: string): Promise<void>
  now: () => number
}

export interface ExplainConsumeOutcome {
  consumed: number
  failedItems: number
  retryableItems: number
  allSettled: boolean
}

/**
 * 逐项、逐句核对并耐久消费提前解释批次结果：
 * - 空响应、格式不合格或漏句不判为成功消费（标记 retryable_failed 留待按需补查）
 * - 内容拒绝（content_filter）按既有规则写入 refusedRow
 * - 用量通过 dedupKey 在同一事务内去重，崩溃重放绝不重复计费
 * - 只有所有项均已落盘为明确终态时 allSettled 才为 true
 */
export async function consumeExplainItems(jobId: string, status: string, handoff: NativeHandoffRecord, deps: ExplainConsumeDeps): Promise<ExplainConsumeOutcome> {
  const items = handoff.explainItems ?? []
  const consumedSet = new Set(handoff.consumedItems)
  handoff.itemStates ??= {}
  let newlyConsumed = 0
  let failedItems = 0
  let retryableItems = 0

  for (const meta of items) {
    const prevState = handoff.itemStates[meta.itemId]
    if (prevState === 'saved' || prevState === 'refused' || prevState === 'permanent_failed' || prevState === 'cancelled') {
      continue
    }

    if (meta.issue && prevState === 'retryable_failed') {
      failedItems++
      retryableItems++
      continue
    }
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
          // 带着重新切词的格式不收，以后用简单的那一份，这一批由 chapter.ts 再排一次
          if (meta.recut && [400, 404, 422].includes(errObj.httpStatus)) simplify(meta.model)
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

    if (!res.ready) {
      if (status === 'cancelled') {
        handoff.itemStates[meta.itemId] = 'cancelled'
        handoff.updatedAt = deps.now()
        await deps.saveHandoff(handoff)
      } else {
        retryableItems++
      }
      continue
    }

    // 解析 OpenRouter JSON 响应并按既有 readExplained + isBad 逐句校验
    let parsed: { id?: string; choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } }
    try {
      parsed = JSON.parse(res.text || '') as typeof parsed
      if (!parsed) throw new Error('explain.bad')
    } catch {
      meta.issue = 'invalid-json'
      failedItems++
      retryableItems++
      handoff.itemStates[meta.itemId] = 'retryable_failed'
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    const choice = parsed.choices?.[0]
    const content = typeof choice?.message?.content === 'string' ? choice.message.content : ''
    const finishReason = choice?.finish_reason ?? ''
    const cost = typeof parsed.usage?.cost === 'number' ? parsed.usage.cost : 0
    const inputTokens = typeof parsed.usage?.prompt_tokens === 'number' ? parsed.usage.prompt_tokens : 0
    const outputTokens = typeof parsed.usage?.completion_tokens === 'number' ? parsed.usage.completion_tokens : 0
    const dedupKey = usageDedupKey(deps.space, jobId, handoff.inputDigest, meta.itemId, parsed.id)

    if (finishReason === 'content_filter' && !content.trim() && meta.lines.length === 1 && meta.single) {
      const refusedRows: ExplainRow[] = meta.lines.map((line, i) => ({
        key: meta.keys[i] ?? '',
        tokenHash: line.tokenHash,
        bookId: meta.bookId,
        native: meta.native,
        sentenceId: line.id,
        text: line.text,
        translation: '',
        structure: '',
        words: [],
        phrases: [],
        grammar: [],
        model: '',
        prompt: PROMPT,
        flex: false,
        cost: 0,
        madeAt: deps.now(),
        refused: true,
      }))
      if (refusedRows.length) await deps.putExplains(refusedRows)
      await deps.addUsage({ use: 'text', model: meta.model, bookId: meta.bookId }, { requests: 1, input: inputTokens, output: outputTokens, cost }, dedupKey)
      consumedSet.add(meta.itemId)
      handoff.consumedItems = [...consumedSet]
      handoff.itemStates[meta.itemId] = 'refused'
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      if (meta.lines[0]) report({ area: 'explain', recovering: true, level: 'error', code: 'explain.bad', operation: meta.single.batch, explanation: { attempt: 3, count: 1, issue: 'filtered', line: meta.single.line, sentence: meta.lines[0].text } })
      newlyConsumed++
      continue
    }

    if (!content.trim()) {
      await deps.addUsage({ use: 'text', model: meta.model, bookId: meta.bookId }, { requests: 1, input: inputTokens, output: outputTokens, cost }, dedupKey)
      meta.issue = finishReason === 'content_filter' ? 'filtered' : 'empty'
      failedItems++
      retryableItems++
      handoff.itemStates[meta.itemId] = 'retryable_failed'
      handoff.updatedAt = deps.now()
      await deps.saveHandoff(handoff)
      continue
    }

    const batch = toExplainBatch(meta)
    const reads = readExplained(content, batch.lines, batch.lang)
    const totalLetters = meta.lines.reduce((n, l) => n + l.text.length, 0) || 1
    const rows: ExplainRow[] = []
    for (const r of reads) {
      const line = meta.lines[r.index]
      const key = meta.keys[r.index]
      if (!line || !key || isBad(r.explained.translation, meta.lang, meta.native)) continue
      rows.push({
        ...r.explained,
        key,
        tokenHash: line.tokenHash,
        bookId: meta.bookId,
        native: meta.native,
        sentenceId: line.id,
        text: line.text,
        model: meta.model,
        prompt: PROMPT,
        flex: meta.pace === 'flex',
        cost: (cost * line.text.length) / totalLetters,
        madeAt: deps.now(),
      })
    }

    if (rows.length > 0) await deps.putExplains(rows)
    await deps.addUsage({ use: 'text', model: meta.model, bookId: meta.bookId }, { requests: 1, input: inputTokens, output: outputTokens, cost }, dedupKey)

    // 只有全部预期句子都通过校验落盘，该项才标为 saved；部分漏句仍记为 retryable_failed，不假完成
    if (rows.length === meta.lines.length) {
      consumedSet.add(meta.itemId)
      handoff.consumedItems = [...consumedSet]
      handoff.itemStates[meta.itemId] = 'saved'
      newlyConsumed++
    } else {
      meta.issue = finishReason === 'length' ? 'truncated' : reads.length < meta.lines.length ? 'missing' : 'wrong-language'
      failedItems++
      retryableItems++
      handoff.itemStates[meta.itemId] = 'retryable_failed'
    }
    handoff.updatedAt = deps.now()
    await deps.saveHandoff(handoff)
  }

  const allSettled = items.every((m) => {
    const st = handoff.itemStates[m.itemId]
    return st === 'saved' || st === 'refused' || st === 'permanent_failed' || st === 'cancelled'
  })
  return { consumed: newlyConsumed, failedItems, retryableItems, allSettled }
}
