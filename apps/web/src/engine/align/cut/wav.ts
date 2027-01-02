import { type Cutter, nameAt, read, unsupported } from './types.ts'

/** WAV：没有压缩，算一算就知道在哪里。切出来再加上同样的文件头 */
export async function openWav(file: Blob): Promise<Cutter> {
  let format: ArrayBuffer | null = null
  let data: { from: number; to: number } | null = null
  for (let at = 12; at + 8 <= file.size && !(format && data); ) {
    const v = await read(file, at, at + 8)
    const size = v.getUint32(4, true)
    if (nameAt(v, 0) === 'fmt ') format = (await read(file, at + 8, at + 8 + size)).buffer
    // 边录边存的文件，长度可能没有写对
    if (nameAt(v, 0) === 'data') data = { from: at + 8, to: Math.min(file.size, at + 8 + size) }
    at += 8 + size + (size & 1)
  }
  if (!format || format.byteLength < 16 || !data) throw unsupported()
  const [head, { from, to }] = [format, data]
  const f = new DataView(head)
  const [rate, block] = [f.getUint32(4, true), f.getUint16(12, true)]
  if (!rate || !block) throw unsupported()
  const placeOf = (second: number) => Math.max(from, Math.min(to, from + Math.floor(second * rate) * block))
  return {
    async cut(start, end) {
      const [a, b] = [placeOf(start), placeOf(end)]
      const top = new DataView(new ArrayBuffer(28 + head.byteLength))
      const name = (at: number, s: string) =>
        new Uint8Array(top.buffer).set(
          Uint8Array.from(s, (c) => c.charCodeAt(0)),
          at,
        )
      name(0, 'RIFF')
      top.setUint32(4, 20 + head.byteLength + (b - a), true)
      name(8, 'WAVEfmt ')
      top.setUint32(16, head.byteLength, true)
      new Uint8Array(top.buffer).set(new Uint8Array(head), 20)
      name(20 + head.byteLength, 'data')
      top.setUint32(24 + head.byteLength, b - a, true)
      return { sound: new Blob([top.buffer, await file.slice(a, b).arrayBuffer()], { type: 'audio/wav' }), at: (a - from) / block / rate, next: b < to ? (b - from) / block / rate : null }
    },
  }
}
