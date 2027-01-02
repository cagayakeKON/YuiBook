import { type Cutter, read, unsupported } from './types.ts'

/** MP3 和 AAC：一小块接一小块，每块开头写着自己有多长。从头数一遍，记下每一秒在文件的哪里 */
interface Frame {
  size: number
  samples: number
  rate: number
}
type Header = (v: DataView, at: number) => Frame | null

const BITRATES = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const
export const mp3Frame: Header = (v, at) => {
  const h = v.getUint32(at)
  // 只认第三层（MP3）
  if (h >>> 21 !== 0x7ff || ((h >>> 17) & 3) !== 1) return null
  const version = (h >>> 19) & 3
  const [rateIndex, bitIndex] = [(h >>> 10) & 3, (h >>> 12) & 15]
  if (version === 1 || rateIndex === 3 || bitIndex === 0 || bitIndex === 15) return null
  const first = version === 3
  const rate = ([44100, 48000, 32000][rateIndex] as number) / (first ? 1 : version === 2 ? 2 : 4)
  const bits = (BITRATES[first ? 1 : 2][bitIndex] as number) * 1000
  return { size: Math.floor(((first ? 144 : 72) * bits) / rate) + ((h >>> 9) & 1), samples: first ? 1152 : 576, rate }
}
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]
export const aacFrame: Header = (v, at) => {
  if (at + 7 > v.byteLength || v.getUint8(at) !== 0xff || (v.getUint8(at + 1) & 0xf6) !== 0xf0) return null
  const rate = AAC_RATES[(v.getUint8(at + 2) >> 2) & 15]
  const size = ((v.getUint8(at + 3) & 3) << 11) | (v.getUint8(at + 4) << 3) | (v.getUint8(at + 5) >> 5)
  return rate && size > 7 ? { size, samples: 1024 * ((v.getUint8(at + 6) & 3) + 1), rate } : null
}

/** 前面的标签（ID3，常常带着封面）有多长 */
export async function tagLength(file: Blob): Promise<number> {
  const v = await read(file, 0, 10)
  if (v.byteLength < 10 || v.getUint8(0) !== 0x49 || v.getUint8(1) !== 0x44 || v.getUint8(2) !== 0x33) return 0
  const size = [6, 7, 8, 9].reduce((n, i) => (n << 7) | (v.getUint8(i) & 0x7f), 0)
  return 10 + size + (v.getUint8(5) & 0x10 ? 10 : 0)
}

const WINDOW = 4 << 20
const LARGEST = 8192
export async function openFrames(file: Blob, from: number, header: Header, type: string): Promise<Cutter> {
  /** 每隔大约一秒记一个位置 */
  const marks: { time: number; at: number }[] = []
  let time = 0
  let at = from
  let lost = 0
  for (let base = from; base < file.size; ) {
    const v = await read(file, base, base + WINDOW)
    const last = base + v.byteLength >= file.size
    let i = at - base
    while (i + 4 <= v.byteLength && (last || i + LARGEST * 2 < v.byteLength)) {
      const f = header(v, i)
      // 后面接着的也是一块，才算认对了
      const next = f && (i + f.size + 4 <= v.byteLength ? header(v, i + f.size) : last ? f : null)
      if (!f || (lost > 0 && !next)) {
        i++
        lost++
        // 找了这么久都没有，不是这种文件
        if (lost > 1 << 20 && !marks.length) throw unsupported()
        continue
      }
      // 第一块常常只写着整个文件的信息，没有声音
      if (!time && !marks.length && isInfo(v, i, f.size)) {
        i += f.size
        continue
      }
      lost = 0
      if (!marks.length || time - (marks.at(-1)?.time ?? 0) >= 1) marks.push({ time, at: base + i })
      time += f.samples / f.rate
      i += f.size
    }
    at = base + i
    if (last || at <= base) break
    base = at
  }
  if (!marks.length) throw unsupported()
  const markAt = (second: number) => {
    let n = 0
    let hi = marks.length
    while (n < hi) {
      const mid = (n + hi) >> 1
      if ((marks[mid] as { time: number }).time <= second) n = mid + 1
      else hi = mid
    }
    return n
  }
  return {
    async cut(start, end) {
      const first = marks[Math.max(0, markAt(start) - 1)] as { time: number; at: number }
      const until = marks[markAt(end)]
      return { sound: new Blob([await file.slice(first.at, until?.at ?? at).arrayBuffer()], { type }), at: first.time, next: until?.time ?? null }
    },
  }
}
function isInfo(v: DataView, at: number, size: number): boolean {
  const end = Math.min(v.byteLength, at + Math.min(size, 60)) - 4
  for (let i = at + 4; i < end; i++) if (v.getUint32(i) === 0x58696e67 || v.getUint32(i) === 0x496e666f) return true
  return false
}
