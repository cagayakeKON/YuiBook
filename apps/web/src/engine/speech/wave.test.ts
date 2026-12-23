import { expect, test } from 'vitest'
import { wavOf } from '../../testing/narrate.ts'
import { mp3, tone } from '../../testing/voice.ts'
import { createPress } from './press.ts'
import { readWave, tidy } from './wave.ts'

const bytes = (samples: Float32Array, rate = 24_000) => wavOf(samples, rate).arrayBuffer()

test('读得出 WAV，也读得出没有文件头的', async () => {
  const wav = await bytes(tone(1), 16_000)
  expect(readWave(wav)).toMatchObject({ rate: 16_000 })
  expect(readWave(wav)?.samples.length).toBe(tone(1).length)
  expect(readWave(wav.slice(44), 'audio/pcm;rate=16000')).toMatchObject({ rate: 16_000 })
  expect(readWave(wav.slice(44), 'audio/pcm')?.rate).toBe(24_000)
})
test('文件头里长度写 0 的，读到最后', async () => {
  const wav = await bytes(tone(1))
  new DataView(wav).setUint32(40, 0, true)
  expect(readWave(wav)?.samples.length).toBe(tone(1).length)
})
test('压缩过的 WAV 不认识', async () => {
  const wav = await bytes(tone(1))
  new DataView(wav).setUint16(20, 6, true)
  expect(readWave(wav)).toBeNull()
})
test('切掉头尾的空白，小的声音放大，大的缩小', () => {
  const rate = 24_000
  const at = (loud: number) => tidy({ samples: tone(1, { blank: 2, loud }) as Float32Array<ArrayBuffer>, rate })
  const [quiet, noisy] = [at(0.05), at(0.9)]
  expect(quiet.voiced).toBeCloseTo(1, 1)
  expect(quiet.samples.length / rate).toBeCloseTo(1.32, 1)
  const loudness = ({ samples }: { samples: Float32Array }) => Math.max(...samples.subarray(rate / 2, rate / 2 + 500))
  expect(loudness(quiet)).toBeCloseTo(loudness(noisy), 1)
})
test('没有声音的，和短得不可能念完的，是坏的。长度照样告诉，因为钱已经花了', async () => {
  const { press } = createPress(mp3)
  expect(await press(await bytes(new Float32Array(24_000)), '', 0.1)).toEqual({ seconds: 1, mp3: null })
  expect(await press(await bytes(tone(0.5)), '', 2)).toMatchObject({ mp3: null })
  expect((await press(new ArrayBuffer(3), '', 0.1)).mp3).toBeNull()
})
test('压好的一秒正好 8000 字节，一帧一帧都完整，所以能直接接起来', async () => {
  const { press } = createPress(mp3)
  for (const seconds of [0.4, 2.3]) {
    const made = (await press(await bytes(tone(seconds)), '', 0.1)).mp3 as Uint8Array
    expect(made.length % 192).toBe(0)
    expect(made.length / 8000).toBeCloseTo(seconds + 0.37, 1)
    for (let at = 0; at < made.length; at += 192) expect([made[at], (made[at + 1] as number) & 0xf0]).toEqual([0xff, 0xf0])
  }
})
