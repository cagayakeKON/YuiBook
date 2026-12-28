import { z } from 'zod'
import { keyed, knock } from '../keys.ts'
import { modelFor } from '../models.ts'
import { paidJson, type RequestProgress, send } from '../send.ts'

const BASE = 'https://api.deepgram.com/v1'

/**
 * 它不让网页查密钥和账户，所以发一段空的录音：密钥不对会先回 401，别的回答都说明认识这把密钥。
 * 2026-12-23 用户用真的密钥连上过。
 */
const { secret, ...deepgram } = keyed('deepgram', async (secret) => {
  const r = await knock(`${BASE}/listen?model=${modelFor('hear').id}&mip_opt_out=true`, { method: 'POST', headers: { Authorization: `Token ${secret}`, 'Content-Type': 'audio/mp4' }, body: new Blob([]) })
  return typeof r === 'string' ? { problem: r } : { usage: null }
})

export { deepgram }

const heard = z.object({
  results: z.object({
    channels: z.array(z.object({ alternatives: z.array(z.object({ words: z.array(z.object({ word: z.string(), punctuated_word: z.string().optional(), start: z.number(), end: z.number() })).default([]) })) })),
  }),
})
export interface Recognized {
  word: string
  from: number
  to: number
}
/** 识别一段录音，要每个词的时间。mip_opt_out 是要求不拿去改进它的模型 */
export async function recognize(sound: Blob, model: string, { code, tidy }: { code: string; tidy: boolean }, running: () => boolean, progress?: RequestProgress): Promise<Recognized[]> {
  const query = new URLSearchParams({ model, language: code, punctuate: 'true', ...(tidy ? { smart_format: 'true' } : {}), mip_opt_out: 'true' })
  const r = await send(`${BASE}/listen?${query}`, { method: 'POST', headers: { 'Content-Type': sound.type }, body: sound }, { service: 'deepgram', secret, authorize: (key) => `Token ${key}`, timeout: 240_000, running, progress })
  const found = heard.safeParse(await paidJson(r))
  if (!found.success) throw new Error('ai.response')
  return (found.data.results.channels[0]?.alternatives[0]?.words ?? []).map((w) => ({ word: w.punctuated_word ?? w.word, from: w.start, to: w.end }))
}
