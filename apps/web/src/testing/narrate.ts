import type { HeardWord } from '../engine/align/locate.ts'

/** 编一段朗读：一句一句念，每个字 0.2 秒，句子之间停 0.5 秒。返回每个字的时间，和每句从第几秒开始 */
export function narrate(lines: readonly string[], { from = 0, gap = 0.5, letter = 0.2 } = {}): { words: HeardWord[]; starts: number[]; end: number } {
  const words: HeardWord[] = []
  let at = from
  const starts = lines.map((line) => {
    at += gap
    const start = at
    for (const word of line.match(/[a-z’']+|[^\sa-z]/gi) ?? []) {
      if (!/[\p{L}\p{N}]/u.test(word)) continue
      const to = at + letter * (/[a-z]/i.test(word) ? word.length / 2 : 1)
      words.push({ word, from: at, to })
      at = to
    }
    return start
  })
  return { words, starts, end: at }
}
/** 念的时候的声音：有字的地方响，别的地方很轻 */
export function waveOf(words: readonly HeardWord[], seconds: number, rate = 8000): Float32Array {
  const out = Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i * 7919) * 0.0005)
  for (const w of words) for (let i = Math.floor(w.from * rate); i < Math.min(out.length, w.to * rate); i++) out[i] = Math.sin(i * 0.3) * 0.4
  return out
}
/** 装成 WAV 文件 */
export function wavOf(samples: Float32Array, rate = 8000): Blob {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const name = (at: number, s: string) =>
    new Uint8Array(v.buffer).set(
      Uint8Array.from(s, (c) => c.charCodeAt(0)),
      at,
    )
  name(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  name(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  name(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (const [i, s] of samples.entries()) v.setInt16(44 + i * 2, Math.round(s * 32767), true)
  return new Blob([v.buffer], { type: 'audio/wav' })
}
