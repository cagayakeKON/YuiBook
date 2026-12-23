import { z } from 'zod'
import type { Spent } from '../../data/index.ts'
import { modelFor } from '../models.ts'
import { send } from '../send.ts'
import { openrouter } from './index.ts'

/** 一道选择题。决策模型不写字，只从给出的选项里挑一个 */
export interface Question {
  /** 要看的东西 */
  state: Record<string, unknown>
  instructions: string
  /** 选项 → 什么时候选它 */
  choices: Record<string, string>
}
export interface Answer extends Partial<Pick<Spent, 'input' | 'output' | 'cached' | 'reasoning'>> {
  choice: string
  /** 花了多少美元 */
  cost: number
}
const count = z.number().nullish()
const details = z.object({ cached_tokens: count, reasoning_tokens: count }).nullish()
/** 几种接口的 token 名字不一样，两种都认 */
const usage = z.object({ cost: count, prompt_tokens: count, completion_tokens: count, input_tokens: count, output_tokens: count, prompt_tokens_details: details, completion_tokens_details: details, input_tokens_details: details, output_tokens_details: details })
const reply = z.object({ answers: z.object({ answer: z.object({ choice: z.string() }) }), usage: usage.nullish() })
export function tokensIn(u: z.infer<typeof usage> | null | undefined) {
  return {
    input: u?.prompt_tokens ?? u?.input_tokens ?? 0,
    output: u?.completion_tokens ?? u?.output_tokens ?? 0,
    cached: (u?.prompt_tokens_details ?? u?.input_tokens_details)?.cached_tokens ?? 0,
    reasoning: (u?.completion_tokens_details ?? u?.output_tokens_details)?.reasoning_tokens ?? 0,
  }
}

export async function decide({ state, instructions, choices }: Question): Promise<Answer> {
  const body = JSON.stringify({ model: modelFor('decide').id, state, questions: { answer: { type: 'choice', instructions, criteria: choices } } })
  const r = await send('https://openrouter.ai/api/v1/decisions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, { service: 'openrouter', secret: openrouter.secret, authorize: (key) => `Bearer ${key}`, timeout: 60_000 })
  const found = reply.safeParse(await r.json().catch(() => null))
  if (!found.success || !(found.data.answers.answer.choice in choices)) throw new Error('openrouter.busy')
  return { choice: found.data.answers.answer.choice, cost: found.data.usage?.cost ?? 0, ...tokensIn(found.data.usage) }
}
