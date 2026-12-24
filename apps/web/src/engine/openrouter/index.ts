import { z } from 'zod'
import { keyed, knock } from '../keys.ts'

export type { KeyProblem } from '../keys.ts'
export * from './catalog.ts'
export { type Chat, chat, type Pace, type Part, type Told } from './chat.ts'
export { type Said, speak } from './speak.ts'
export { spentOn } from './spent.ts'

const BASE = 'https://openrouter.ai/api/v1'
/** 上限按“这一期还剩多少”算，每月重设的密钥也对 */
const info = z.object({ data: z.object({ usage: z.number(), limit: z.number().nullish(), limit_remaining: z.number().nullish(), usage_monthly: z.number().nullish() }) })

export const openrouter = keyed('openrouter', async (secret) => {
  const r = await knock(`${BASE}/key`, { headers: { Authorization: `Bearer ${secret}` } })
  if (typeof r === 'string') return { problem: r }
  const found = info.safeParse(await r.json().catch(() => null))
  if (!found.success) return { problem: 'busy' }
  const { usage, limit = null, limit_remaining: left = null, usage_monthly: month = null } = found.data.data
  return { usage: { used: limit !== null && left !== null ? Math.max(0, limit - left) : usage, limit, month } }
})
