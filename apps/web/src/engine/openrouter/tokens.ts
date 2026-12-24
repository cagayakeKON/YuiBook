import { z } from 'zod'

const count = z.number().nullish()
const details = z.object({ cached_tokens: count, reasoning_tokens: count }).nullish()
/** 几种接口的 token 名字不一样，两种都认 */
export const usage = z.object({ cost: count, prompt_tokens: count, completion_tokens: count, input_tokens: count, output_tokens: count, prompt_tokens_details: details, completion_tokens_details: details, input_tokens_details: details, output_tokens_details: details })
export function tokensIn(u: z.infer<typeof usage> | null | undefined) {
  return {
    input: u?.prompt_tokens ?? u?.input_tokens ?? 0,
    output: u?.completion_tokens ?? u?.output_tokens ?? 0,
    cached: (u?.prompt_tokens_details ?? u?.input_tokens_details)?.cached_tokens ?? 0,
    reasoning: (u?.completion_tokens_details ?? u?.output_tokens_details)?.reasoning_tokens ?? 0,
  }
}
