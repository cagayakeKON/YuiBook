import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { createLedger } from '../../data/index.ts'
import { answerTo, jobOf, PHONE, textOf } from '../../testing/explain.ts'
import { consumeExplainItems, type ExplainConsumeDeps } from '../native/consumeExplain.ts'
import { buildOpenRouterChatBody } from '../native/openrouterRequest.ts'
import { HANDOFF_SCHEMA_VERSION, type NativeHandoffRecord, toExplainBatch, toSerializableExplainItem } from '../native/types.ts'
import type { Chat } from '../openrouter/chat.ts'
import { createAsk } from './ask.ts'
import { explainPrompt } from './prompt.ts'
import { isSimplified, promptFor } from './simpler.ts'

const withRecuts = (it: { system: string; format?: unknown }) => [it.system.includes('- recuts:'), JSON.stringify(it.format).includes('recuts')]
const job = { ...jobOf([PHONE]), recut: true }
const prompt = explainPrompt(job)
const how = { pace: 'fast', bookId: null, about: 100 } as const
/** 收到重新切词的格式就退回的供应商 */
function strict(model: string, refuse: (ask: Chat) => string | null) {
  const asked: Chat[] = []
  const ask = createAsk({
    ledger: createLedger(`strict-${model}`),
    async chat(it) {
      asked.push(it)
      const code = refuse(it)
      if (code) throw new Error(code)
      return { text: answerTo(textOf(it)), finish: 'done', id: '', spent: null }
    },
    model: async () => ({ id: model, least: null, capped: true, sees: true, flex: true, price: null }),
    onGuess: () => undefined,
  })
  return { asked, ask }
}

test('格式里没有给重新切的词套词性表，词性写在要求里；两份除了重新切词都一样', () => {
  expect(withRecuts(prompt)).toEqual([true, true])
  expect(prompt.simpler && withRecuts(prompt.simpler)).toEqual([false, false])
  expect(prompt.simpler?.user).toBe(prompt.user)
  expect(JSON.stringify(prompt.format).match(/"enum"/g)).toHaveLength(2)
  expect(prompt.system).toMatch(/p the part of speech, one of NOUN, /)
  expect(explainPrompt({ ...job, only: [new Set([0])] }).simpler).toBeUndefined()
})
test('对方不收带重新切词的格式：换简单的再问一次，解释照常有，以后直接用简单的', async () => {
  const t = strict('picky', (it) => (withRecuts(it)[1] ? 'openrouter.refused' : null))
  expect((await t.ask(prompt, how)).text).toContain('第1句的译文')
  expect(t.asked.map((it) => withRecuts(it)[1])).toEqual([true, false])
  await t.ask(prompt, how)
  expect(t.asked.map((it) => withRecuts(it)[1])).toEqual([true, false, false])
  expect([isSimplified('picky'), isSimplified('other')]).toEqual([true, false])
  expect(promptFor('other', prompt)).toBe(prompt)
})
test('换了简单的还是不收，或者是别的原因没做成：照原来的原因报，不记住', async () => {
  const never = strict('gone', () => 'openrouter.refused')
  await expect(never.ask(prompt, how)).rejects.toThrow('openrouter.refused')
  expect(never.asked).toHaveLength(2)
  const poor = strict('poor', () => 'openrouter.credit')
  await expect(poor.ask(prompt, how)).rejects.toThrow('openrouter.credit')
  expect(poor.asked).toHaveLength(1)
  expect([isSimplified('gone'), isSimplified('poor')]).toEqual([false, false])
})
test('后台队列里被退回的：记住这个模型，下一批的请求不再带', async () => {
  const body = (model: string) => JSON.parse(buildOpenRouterChatBody({ model, batch: job, pace: 'fast' }))
  expect(JSON.stringify(body('native')).includes('recuts')).toBe(true)
  const item = toSerializableExplainItem('batch_1_0', job, ['k'], 'native', 'fast')
  const handoff: NativeHandoffRecord = { schemaVersion: HANDOFF_SCHEMA_VERSION, nativeJobId: 'n', businessJobId: 'b', kind: 'explain', phase: 'submitted', space: '', accountId: '', server: '', bookId: 'b1', inputDigest: 'd', explainItems: [item], consumedItems: [], itemStates: {}, updatedAt: 0 }
  const deps = (httpStatus: number): ExplainConsumeDeps => ({ space: '', readResult: async () => ({ ready: false, failed: true, error: JSON.stringify({ httpStatus, error: '' }) }), saveHandoff: async () => undefined, putExplains: async () => undefined, addUsage: async () => undefined, now: () => 1 })
  await consumeExplainItems('n', 'failed', { ...handoff, itemStates: {} }, deps(401))
  expect(isSimplified('native')).toBe(false)
  expect((await consumeExplainItems('n', 'failed', { ...handoff, itemStates: {} }, deps(400))).allSettled).toBe(true)
  expect(isSimplified('native')).toBe(true)
  expect(JSON.stringify(body('native')).includes('recuts')).toBe(false)
})

describe('没有打开“AI 自动修正分词”', () => {
  const plain = jobOf([PHONE])
  test('请求里不提重新切词，也就没有更简单的一份；别的要求一样', () => {
    const off = explainPrompt(plain)
    expect(withRecuts(off)).toEqual([false, false])
    expect(off.simpler).toBeUndefined()
    expect(off).toEqual(prompt.simpler)
  })
  test('被退回时照原因报，不白问第二次', async () => {
    const t = strict('off', () => 'openrouter.refused')
    await expect(t.ask(explainPrompt(plain), how)).rejects.toThrow('openrouter.refused')
    expect(t.asked).toHaveLength(1)
    expect(isSimplified('off')).toBe(false)
  })
  test('后台队列照交出去时的设置问，被退回也不当成不收重新切词', async () => {
    const items = [plain, job].map((it) => toSerializableExplainItem('batch_1_0', it, ['k'], 'queue', 'fast'))
    expect(items.map((it) => withRecuts(explainPrompt(toExplainBatch(structuredClone(it))))[1])).toEqual([false, true])
    const handoff: NativeHandoffRecord = { schemaVersion: HANDOFF_SCHEMA_VERSION, nativeJobId: 'n', businessJobId: 'b', kind: 'explain', phase: 'submitted', space: '', accountId: '', server: '', bookId: 'b1', inputDigest: 'd', explainItems: items.slice(0, 1), consumedItems: [], itemStates: {}, updatedAt: 0 }
    await consumeExplainItems('n', 'failed', handoff, { space: '', readResult: async () => ({ ready: false, failed: true, error: JSON.stringify({ httpStatus: 400, error: '' }) }), saveHandoff: async () => undefined, putExplains: async () => undefined, addUsage: async () => undefined, now: () => 1 })
    expect(isSimplified('queue')).toBe(false)
  })
})
