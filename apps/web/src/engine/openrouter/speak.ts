import { type OnRetry, send } from '../send.ts'
import { secret } from './key.ts'

/** 收到的声音 */
export interface Said {
  sound: ArrayBuffer
  /** 对方说的格式，没有文件头时要从这里看一秒几次 */
  type: string
  /** 这次请求的编号，以后用来问实际花了多少 */
  id: string | null
}
/** 人正等着听的，忙的时候只多等两次 */
const SOON = [1_500, 4_000]

/** 念一段文字。patient：没有人在等，忙的时候可以慢慢等 */
export async function speak({ model, voice, text, style }: { model: string; voice: string; text: string; style: string }, patient: boolean, running = () => true, onRetry?: OnRetry): Promise<Said> {
  // Gemini 给不了 MP3。WAV 里写着一秒几次，别的模型不一定有 WAV
  const body = JSON.stringify({ model, voice, input: text, instructions: style, response_format: model.startsWith('google/') ? 'wav' : 'pcm' })
  const r = await send('https://openrouter.ai/api/v1/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, { service: 'openrouter', secret, authorize: (key) => `Bearer ${key}`, timeout: 90_000, running, onRetry, ...(patient ? {} : { waits: SOON }) })
  return { sound: await r.arrayBuffer(), type: r.headers.get('content-type') ?? '', id: r.headers.get('x-generation-id') }
}
