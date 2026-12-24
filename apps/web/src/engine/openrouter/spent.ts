import { z } from 'zod'
import type { Real } from '../../data/usage/index.ts'
import { knock } from '../keys.ts'
import { responseJson } from '../send.ts'
import { secret } from './key.ts'

const count = z.number().nullish()
const answer = z.object({
  data: z.object({ total_cost: z.number(), tokens_prompt: count, tokens_completion: count, native_tokens_prompt: count, native_tokens_completion: count, native_tokens_cached: count, native_tokens_reasoning: count }),
})

/** 拿请求的编号去问实际花了多少。null 是现在问不到：刚做完的，对方要过一会儿才记好 */
export async function spentOn(id: string): Promise<Real | null> {
  const key = await secret()
  if (!key) return null
  const r = await knock(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } })
  if (typeof r === 'string' || !r.ok) return null
  const found = answer.safeParse(await responseJson(r))
  if (!found.success) return null
  const d = found.data.data
  const [input, output] = [d.native_tokens_prompt ?? d.tokens_prompt, d.native_tokens_completion ?? d.tokens_completion]
  // 只有金额、没有 token 的，不能拿 0 去换掉估的
  if (input == null || output == null) return null
  return { input, output, cached: d.native_tokens_cached ?? 0, reasoning: d.native_tokens_reasoning ?? 0, cost: d.total_cost }
}
