import type { BrowserContext } from '@playwright/test'
import { type Asked, sentencesIn, streamed, whole, write } from './writer.ts'

export const GOOD = { openrouter: 'sk-or-v1-made-up-for-tests-3f9a', deepgram: 'made-up-for-tests-71c0' }
const HOSTS = { openrouter: 'https://openrouter.ai', deepgram: 'https://api.deepgram.com' }
export const SERVICE_HOSTS: readonly string[] = Object.values(HOSTS)
export const isService = (url: string): boolean => Object.values(HOSTS).some((h) => url.startsWith(h))

/** 编一个 OpenRouter 列表里的模型。价格是每百万 token 多少美元 */
const model = (kind: string, id: string, name: string, [input, output]: [number, number], more = {}) => ({
  id,
  name,
  created: 1_790_000_000,
  architecture: { input_modalities: ['text', 'image'], output_modalities: [kind] },
  pricing: { prompt: String(input / 1e6), completion: String(output / 1e6) },
  supported_parameters: ['structured_outputs'],
  ...more,
})
const VOICES = { supported_voices: ['Sulafat', 'Kore', 'Puck', 'Achernar', 'Charon', 'Zephyr'] }
const MODELS = [
  model('text', 'google/gemini-4-hydrogen', 'Google: Gemini 4 Hydrogen', [1.5, 7.5]),
  model('text', 'google/gemini-3.5-flash-lite', 'Google: Gemini 3.5 Flash Lite', [0.3, 2.5]),
  model('text', 'google/gemini-4-neon', 'Google: Gemini 4 Neon', [3, 15]),
  model('text', 'maker/writer-1', 'Maker: Writer 1', [1, 4], { architecture: { input_modalities: ['text'], output_modalities: ['text'] } }),
  model('text', 'maker/writer-2', 'Maker: Writer 2 with a Very Long Name That Has to Wrap', [2, 8], { expiration_date: '2099-01-28' }),
  model('text', 'maker/writer-1:batch', 'Maker: Writer 1 (batch)', [0.5, 2]),
  model('text', 'maker/no-format', 'Maker: Writer without a fixed format', [1, 4], { supported_parameters: [] }),
  ...Array.from({ length: 24 }, (_, i) => model('text', `other/model-${i + 1}`, `Other: Model ${i + 1}`, [1, i])),
  model('speech', 'google/gemini-3.8-flash-lite-tts', 'Google: Gemini 3.8 Flash Lite TTS', [0.5, 6], VOICES),
  model('speech', 'google/gemini-3.8-flash-tts', 'Google: Gemini 3.8 Flash TTS', [0.5, 9], VOICES),
  model('decisions', 'google/gemini-decision-2', 'Google: Gemini Decision 2', [0.1, 0]),
  model('decisions', 'typesafe/jev-1.16', 'TypeSafe: Jev 1.16', [0.021, 0]),
]

/** 响这么多秒的声音，一秒 24000 次 */
function tone(seconds: number): Buffer {
  const samples = Math.round(seconds * 24_000)
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + samples * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(24_000, 24)
  wav.writeUInt32LE(48_000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 0.15) * 6000), 44 + i * 2)
  return wav
}

export interface ServiceRequest {
  url: string
  method: string
  /** 请求头里的密钥，没有 Bearer 或 Token 那个字 */
  key: string
  json(): unknown
}
export interface ServiceReply {
  status: number
  headers: Record<string, string>
  body: string | Buffer
}
/** 识别出的一个词 */
export interface Heard {
  word: string
  from: number
  to: number
}
/** 假的 AI 服务：只认识上面两把编出来的密钥。测试不连真的，也不花钱 */
export class FakeServices {
  /** 收到过的地址，密钥不能出现在里面 */
  readonly urls: string[] = []
  used = 1.32
  limit: number | null = 10
  /** 连不上 */
  down = false
  /** 录音里念的字。识别时照着回答 */
  speech: readonly Heard[] = []
  /** Deepgram 的额度用完了 */
  poor = false
  /** 识别到一半，一直没有回答 */
  slow = false
  /** 识别了几次，问了几句，念了几句 */
  readonly count = { heard: 0, asked: 0, said: 0 }
  /** 念过什么，用什么声音 */
  readonly said: { input: string; voice: string; model: string }[] = []
  /** 念之前等多久，毫秒 */
  thinking = 0
  /** 测试可暂扣已收到的请求，直到客户端被关闭。 */
  beforeChatReply?: (request: Asked) => Promise<void>
  /** 念一个字多少秒。太短会被当成没有念完 */
  pace = 0.12
  /** 问过文本模型什么 */
  readonly chats: Asked[] = []
  pictureResponse?: string
  /** 不肯回答带着这几个字的 */
  refuses = ''
  omitGloss = ''
  /** 一直很忙 */
  full = false
  /** 已经下线的模型 */
  readonly gone = new Set<string>()
  async listen(context: BrowserContext): Promise<void> {
    await context.route(
      (url) => isService(url.href),
      async (route) => {
        const r = route.request()
        const said = await this.respond({ url: r.url(), method: r.method(), key: ((await r.headerValue('authorization')) ?? '').split(' ')[1] ?? '', json: () => r.postDataJSON() })
        if (said === 'drop') return route.abort()
        if (said !== 'hang') return route.fulfill(said)
      },
    )
  }
  /** 收到一次请求怎么回答。网页测试从浏览器里截，Windows 桌面版的测试是真的 HTTPS，两边用的是同一个 */
  async respond({ url, method, key, json }: ServiceRequest): Promise<ServiceReply | 'drop' | 'hang'> {
    const headers = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-generation-id, retry-after', 'access-control-allow-headers': '*, authorization, content-type', 'access-control-allow-methods': '*' }
    if (method === 'OPTIONS') return { status: 204, headers, body: '' }
    if (this.down) return 'drop'
    this.urls.push(url)
    const answer = (status: number, body: unknown): ServiceReply => ({ status, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/v1/listen' && key === GOOD.deepgram && searchParams.has('language')) {
      if (this.poor) return answer(402, { err_code: 'ASR_PAYMENT_REQUIRED' })
      this.count.heard++
      if (this.slow) return 'hang'
      return answer(200, { results: { channels: [{ alternatives: [{ words: this.speech.map((w) => ({ word: w.word, start: w.from, end: w.to })) }] }] } })
    }
    if (pathname === '/api/v1/decisions' && key === GOOD.openrouter) {
      this.count.asked++
      return answer(200, { answers: { answer: { type: 'choice', choice: 'here' } }, usage: { cost: 0.0001 } })
    }
    if (pathname === '/api/v1/audio/speech' && key === GOOD.openrouter) {
      this.count.said++
      const it = json() as (typeof this.said)[number]
      this.said.push({ input: it.input, voice: it.voice, model: it.model })
      const id = `gen-${this.count.said}-${it.input.length}`
      if (this.thinking) await new Promise((done) => setTimeout(done, this.thinking))
      return { status: 200, headers: { ...headers, 'x-generation-id': id, 'content-type': 'audio/wav' }, body: tone(it.input.length * this.pace) }
    }
    if (pathname === '/api/v1/chat/completions' && key === GOOD.openrouter) {
      const it = json() as Asked
      this.chats.push(it)
      if (this.beforeChatReply) await this.beforeChatReply(it)
      const id = `gen-chat-${this.chats.length}`
      if (this.thinking) await new Promise((done) => setTimeout(done, this.thinking))
      if (this.poor) return answer(402, { error: { code: 402, message: 'Insufficient credits' } })
      if (this.full) return answer(503, { error: { code: 503, message: 'No capacity' } })
      if (this.refuses && sentencesIn(it).some((s) => s.includes(this.refuses))) return answer(403, { error: { code: 403, message: 'PROHIBITED_CONTENT' } })
      const said = it.response_format?.json_schema.name === 'picture' && this.pictureResponse ? this.pictureResponse : write(it, this.omitGloss)
      return it.stream === false ? answer(200, JSON.parse(whole(said, id))) : { status: 200, headers: { ...headers, 'content-type': 'text/event-stream' }, body: streamed(said, id) }
    }
    if (pathname === '/api/v1/generation' && key === GOOD.openrouter) {
      const letters = Number(searchParams.get('id')?.split('-')[2])
      return answer(200, { data: { total_cost: letters * 1e-5, native_tokens_prompt: letters + 10, native_tokens_completion: letters * 4 } })
    }
    const kind = pathname === '/api/v1/models' && searchParams.get('output_modalities')
    if (kind) return answer(200, { data: MODELS.filter((m) => m.architecture.output_modalities.includes(kind) && !this.gone.has(m.id)) })
    if (url.startsWith(HOSTS.openrouter)) return key === GOOD.openrouter ? answer(200, { data: { usage: this.used, limit: this.limit, limit_remaining: this.limit === null ? null : this.limit - this.used, usage_monthly: this.used } }) : answer(401, { error: { code: 401 } })
    return key === GOOD.deepgram ? answer(400, { err_code: 'Bad Request' }) : answer(401, { err_code: 'INVALID_AUTH' })
  }
}
