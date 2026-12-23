import { createEncoder } from 'wasm-media-encoders'

const RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]
export type Encode = (samples: Float32Array, rate: number) => Uint8Array<ArrayBuffer>

/**
 * 压成 MP3，一声道，每秒固定 64 kbps。24000 次一秒时每一帧正好 192 字节，
 * 一帧一帧互不相干，所以几个文件首尾相接就是一个文件，不用重新压。
 */
export async function openMp3(wasm: string | Uint8Array<ArrayBuffer>): Promise<Encode> {
  const encoder = await createEncoder('audio/mpeg', wasm)
  return (samples, rate) => {
    if (!RATES.includes(rate)) throw new Error('speech.rate')
    encoder.configure({ sampleRate: rate, channels: 1, bitrate: 64, outputSampleRate: 24000 })
    // 交出来的是它自己的内存，下一次就变了，要抄一份
    const parts = [encoder.encode([samples]).slice(), encoder.finalize().slice()]
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  }
}
