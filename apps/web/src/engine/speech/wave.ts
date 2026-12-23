/** 声音的处理，只计算。在后台线程里用，也能直接测 */
export interface Wave {
  samples: Float32Array<ArrayBuffer>
  rate: number
}
const FRAME = 0.01
/** 开头留一点，不切掉字头 */
const HEAD = 0.04
/** 结尾留这么长，接起来听时就是句子之间的停顿 */
const TAIL = 0.28
/** 说话的平均响度，和最多放大到哪里 */
const LOUD = 0.1
const PEAK = 0.97
const MOST_GAIN = 6

/** 收到的声音：WAV，或者没有文件头的 16 位 PCM */
export function readWave(bytes: ArrayBuffer, type = ''): Wave | null {
  const v = new DataView(bytes)
  const name = (at: number) => (at + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)) : '')
  let rate = Number(/rate=(\d+)/.exec(type)?.[1] ?? 24_000)
  let channels = 1
  let [from, to] = [0, v.byteLength]
  if (name(0) === 'RIFF') {
    from = to = 0
    for (let at = 12; at + 8 <= v.byteLength; ) {
      const size = v.getUint32(at + 4, true)
      if (name(at) === 'fmt ') {
        if (v.getUint16(at + 8, true) !== 1 || v.getUint16(at + 22, true) !== 16) return null
        channels = v.getUint16(at + 10, true)
        rate = v.getUint32(at + 12, true)
      }
      if (name(at) === 'data') {
        // 边做边发的文件，长度写的是 0 或者很大的数
        ;[from, to] = [at + 8, size > 0 ? Math.min(v.byteLength, at + 8 + size) : v.byteLength]
        break
      }
      at += 8 + size + (size % 2)
    }
  }
  const step = channels * 2
  const samples = new Float32Array(Math.max(0, Math.floor((to - from) / step)))
  for (let i = 0; i < samples.length; i++) samples[i] = v.getInt16(from + i * step, true) / 32768
  return { samples, rate }
}

export interface Tidied {
  samples: Float32Array<ArrayBuffer>
  /** 真的有声音的部分有几秒 */
  voiced: number
}
/** 切掉头尾的空白，把音量拉到差不多大 */
export function tidy({ samples, rate }: Wave): Tidied {
  const size = Math.max(1, Math.round(rate * FRAME))
  const loud: number[] = []
  for (let at = 0; at < samples.length; at += size) {
    let sum = 0
    const end = Math.min(samples.length, at + size)
    for (let i = at; i < end; i++) sum += (samples[i] as number) ** 2
    loud.push(Math.sqrt(sum / (end - at)))
  }
  const most = loud.reduce((a, b) => Math.max(a, b), 0)
  const limit = Math.max(0.002, most * 0.03)
  const first = loud.findIndex((x) => x > limit)
  if (first < 0) return { samples: new Float32Array(), voiced: 0 }
  const last = loud.findLastIndex((x) => x > limit) + 1
  const speaking = loud.slice(first, last).filter((x) => x > limit)
  const level = Math.sqrt(speaking.reduce((sum, x) => sum + x * x, 0) / speaking.length)
  const from = Math.max(0, Math.round(first * size - HEAD * rate))
  const to = last * size
  let peak = 0
  for (let i = from; i < Math.min(samples.length, to); i++) peak = Math.max(peak, Math.abs(samples[i] as number))
  const gain = Math.min(LOUD / level, PEAK / peak, MOST_GAIN)
  const out = new Float32Array(Math.round(to - from + TAIL * rate))
  for (let i = 0; i < out.length; i++) out[i] = (samples[from + i] ?? 0) * gain
  // 最后很快变小，接到下一句时没有杂音
  const fade = Math.round(rate * 0.02)
  for (let i = 1; i <= Math.min(fade, out.length); i++) out[out.length - i] = ((out[out.length - i] as number) * (i - 1)) / fade
  return { samples: out, voiced: ((last - first) * size) / rate }
}
