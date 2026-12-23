import { readFile } from 'node:fs/promises'
import { createLedger, createSoundTable } from '../data/index.ts'
import { createPress } from '../engine/speech/press.ts'
import { createSounds, type SoundTools } from '../engine/speech/sounds.ts'
import { openMp3 } from '../platform/web/encode.ts'
import { wavOf } from './narrate.ts'

export const mp3 = async () => openMp3(new Uint8Array(await readFile(new URL('../../node_modules/wasm-media-encoders/wasm/mp3.wasm', import.meta.url))))
/** 响几秒的声音，前后各留一点空白 */
export function tone(seconds: number, { rate = 24_000, blank = 0.3, loud = 0.2 } = {}): Float32Array {
  return Float32Array.from({ length: Math.round((seconds + blank * 2) * rate) }, (_, i) => (i / rate >= blank && i / rate < seconds + blank ? Math.sin(i * 0.2) * loud : 0))
}
let n = 0
/** 假的朗读服务：每个字响 0.15 秒。记下收到过什么 */
export function fakeVoice(more: Partial<SoundTools> = {}, name = `voice-${++n}`) {
  const asked: { model: string; voice: string; text: string; patient: boolean }[] = []
  const table = createSoundTable(name)
  const ledger = createLedger(`${name}-usage`)
  const told: string[] = []
  const service = {
    /** 对方怎么回答 */
    answer: async (text: string): Promise<Float32Array> => tone(text.length * 0.15),
    model: 'google/tts',
    voices: [] as string[],
  }
  let time = 0
  const open = (other: Partial<SoundTools> = {}) =>
    createSounds({
      table,
      ledger,
      async speak({ model, voice, text }, patient) {
        asked.push({ model, voice, text, patient })
        const id = `gen-${asked.length}`
        return { sound: await wavOf(await service.answer(text), 24_000).arrayBuffer(), type: 'audio/wav', id }
      },
      press: createPress(mp3).press,
      model: () => ({ id: service.model, voices: service.voices, price: { input: 0.000001, output: 0.00001 } }),
      keep: () => told.push('keep'),
      onFull: () => told.push('full'),
      onGuess: () => undefined,
      now: () => ++time,
      ...more,
      ...other,
    })
  return { asked, table, ledger, told, service, sounds: open(), reopen: open, texts: () => asked.map((a) => a.text) }
}
