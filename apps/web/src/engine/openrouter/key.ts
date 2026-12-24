import { z } from 'zod'
import { keyed, knock } from '../keys.ts'
import { responseJson } from '../send.ts'

const BASE = 'https://openrouter.ai/api/v1'
/** 上限按“这一期还剩多少”算，每月重设的密钥也对 */
const info = z.object({ data: z.object({ usage: z.number(), limit: z.number().nullish(), limit_remaining: z.number().nullish(), usage_monthly: z.number().nullish() }) })

export const { secret, ...openrouter } = keyed('openrouter', async (secret) => {
  const r = await knock(`${BASE}/key`, { headers: { Authorization: `Bearer ${secret}` } })
  if (typeof r === 'string') return { problem: r }
  const found = info.safeParse(await responseJson(r))
  if (!found.success) return { problem: 'busy' }
  const { usage, limit = null, limit_remaining: left = null, usage_monthly: month = null } = found.data.data
  return { usage: { used: limit !== null && left !== null ? Math.max(0, limit - left) : usage, limit, month } }
})

/** 对齐前只要知道能不能提问，密钥留在发请求的模块里。 */
export const hasKey = async (): Promise<boolean> => (await secret()) !== null
