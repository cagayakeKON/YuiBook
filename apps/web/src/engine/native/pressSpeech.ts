import { BYTES_PER_SECOND, type Spent } from '../../data/index.ts'
import { tokensOf } from '../models.ts'
import { catalog, loadCatalog } from '../openrouter/index.ts'
import { leastSeconds, TOKENS_PER_SECOND } from '../speech/sounds.ts'
import { press } from '../speech/worker.ts'
import type { SerializableSpeechItem } from './types.ts'

/** 后台收回来的声音，按网页自己生成时的同一套办法切好、压成 MP3，时长和用量按真的声音算 */
export async function pressSpeech(bytes: Uint8Array<ArrayBuffer>, type: string, meta: SerializableSpeechItem): Promise<{ mp3: Uint8Array<ArrayBuffer> | null; length: number; spent: Partial<Spent> }> {
  // 顺便取一次价格。没有网时先记 0，问到实际花费以后再换
  void loadCatalog('speech')
  const { seconds, mp3 } = await press(bytes.slice().buffer, type, leastSeconds(meta.lang, meta.text))
  const price = catalog.speech.getState().models.find((m) => m.id === meta.model)?.price
  const input = tokensOf(meta.text + meta.style)
  const output = Math.ceil(seconds * TOKENS_PER_SECOND)
  return { mp3, length: (mp3?.length ?? 0) / BYTES_PER_SECOND, spent: { requests: 1, input, output, seconds, cost: price ? input * price.input + output * price.output : 0, guessed: 1 } }
}
