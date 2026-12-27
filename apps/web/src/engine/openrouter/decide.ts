import { z } from 'zod'
import type { Spent } from '../../data/index.ts'
import { modelFor } from '../models.ts'
import { type OnRetry, paidJson, send } from '../send.ts'
import { secret } from './key.ts'
import { tokensIn, usage } from './tokens.ts'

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
const reply = z.object({ answers: z.object({ answer: z.object({ choice: z.string() }) }), usage: usage.nullish() })

export async function decide({ state, instructions, choices }: Question, running: () => boolean, onRetry?: OnRetry): Promise<Answer> {
  const body = JSON.stringify({ model: modelFor('decide').id, state, questions: { answer: { type: 'choice', instructions, criteria: choices } } })
  const r = await send('https://openrouter.ai/api/v1/decisions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, { service: 'openrouter', secret, authorize: (key) => `Bearer ${key}`, timeout: 60_000, running, onRetry })
  const found = reply.safeParse(await paidJson(r))
  if (!found.success || !Object.hasOwn(choices, found.data.answers.answer.choice)) throw new Error('ai.response')
  return { choice: found.data.answers.answer.choice, cost: found.data.usage?.cost ?? 0, ...tokensIn(found.data.usage) }
}
