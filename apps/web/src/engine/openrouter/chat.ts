import { z } from 'zod'
import { handleFailure } from '../../errors.ts'
import { again, no, type OnRetry, stream } from '../send.ts'
import { secret } from './key.ts'
import { tokensIn, usage } from './tokens.ts'

/** 一段文字，或者一张图片（data: 开头的地址） */
export type Part = { text: string } | { image: string }
export interface Chat {
  onRetry?: OnRetry
  once?: boolean
  running?(): boolean
  model: string
  system: string
  user: readonly Part[]
  /** 回答要照这个格式。没有就是普通文字 */
  format?: { name: string; schema: object } | undefined
  /** 回答以前想到哪一档。null 是听它自己的 */
  effort: string | null
  /** 最多写这么多 token，想的也算。null 是这个模型不能限制 */
  most: number | null
  /** now 有人在等；fast 没有人在等，忙的时候慢慢再试；flex 半价，要排队 */
  pace: Pace
}
export type Pace = 'now' | 'fast' | 'flex'
export interface Told {
  /** 可能一个字都没有写 */
  text: string
  /** done 写完了；long 太长，写到一半；content 对方不肯接着写；cut 传到一半断了 */
  finish: 'done' | 'long' | 'content' | 'cut'
  /** 这次请求的编号，断掉的可以拿它去问花了多少 */
  id: string | null
  /** 用了多少。断掉的不知道 */
  spent: { input: number; output: number; cached: number; reasoning: number; cost: number } | null
}

const trouble = z.object({ code: z.union([z.number(), z.string()]).nullish(), message: z.string().nullish() })
const chunk = z.object({
  id: z.string().nullish(),
  choices: z.array(z.object({ delta: z.object({ content: z.string().nullish() }).nullish(), finish_reason: z.string().nullish() })).nullish(),
  usage: usage.nullish(),
  error: trouble.nullish(),
})
const FINISH: Record<string, Told['finish']> = { stop: 'done', length: 'long', content_filter: 'content', error: 'cut' }

/** 有人在等的只多等一次；半价的，对方说一次要 1 到 15 分钟 */
const HOW: Record<Pace, { timeout: number; waits?: readonly number[] }> = {
  now: { timeout: 100_000, waits: [1_500] },
  fast: { timeout: 300_000 },
  flex: { timeout: 1_000_000, waits: [10_000, 30_000, 60_000] },
}

/** 问一次，边写边给。对方不支持中途取消，断开也照样收钱，所以发出去就等它写完 */
export async function chat({ model, system, user, format, effort, most, pace, running, once, onRetry }: Chat, onText: (text: string) => void = () => undefined): Promise<Told> {
  const parts = user.map((p) => ('text' in p ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: p.image } }))
  const body = JSON.stringify({
    model,
    stream: true,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: parts },
    ],
    ...(format ? { response_format: { type: 'json_schema', json_schema: { name: format.name, strict: true, schema: format.schema } } } : {}),
    ...(most ? { max_tokens: most } : {}),
    ...(effort ? { reasoning: { effort } } : {}),
    ...(pace === 'flex' ? { service_tier: 'flex' } : {}),
    // 只用做得到这些要求的，也只用不拿去改进模型的
    provider: { data_collection: 'deny', require_parameters: true },
  })
  let text = ''
  let finish: Told['finish'] | null = null
  let id: string | null = null
  let spent: Told['spent'] = null
  let malformed: Error | undefined
  const whole = await stream('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, { service: 'openrouter', secret, authorize: (key) => `Bearer ${key}`, running, onRetry, ...HOW[pace], ...(once && { waits: [] }) }, (data) => {
    if (data === '[DONE]') return text !== ''
    const found = chunk.safeParse(readJson(data))
    if (!found.success) {
      malformed ??= new Error('ai.response')
      return text !== ''
    }
    const { choices, usage: used, error, id: name } = found.data
    id = name ?? id
    if (used) spent = { ...tokensIn(used), cost: used.cost ?? 0 }
    const [first] = choices ?? []
    const more = first?.delta?.content
    if (more) {
      text += more
      onText(text)
    }
    if (first?.finish_reason) finish = FINISH[first.finish_reason] ?? 'done'
    if (error && !text) throw /prohibited|safety|blocked|filter|flagged|moderation/i.test(error.message ?? '') ? no('content') : again()
    return text !== ''
  })
  if (malformed) {
    if (!text && !finish) throw malformed
    handleFailure(malformed, { area: 'network', level: 'warning', code: 'ai.response', recovering: true })
  }
  return { text, finish: whole ? (finish ?? 'cut') : finish === 'done' ? 'done' : 'cut', id, spent }
}
const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
