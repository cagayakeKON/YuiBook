import { type Cutter, lastUpTo, nameAt, read, unsupported } from './types.ts'

/**
 * M4A、M4B：目录（moov）写着每一小块声音在哪里、多长。把要的那些取出来，重新写一份小目录，就是能单独播放的文件。
 * 声音是哪种编码写在 stsd 里，原样抄过去，不用认识它。
 */
interface Box {
  name: string
  /** 内容从哪里到哪里 */
  from: number
  to: number
}
function boxes(v: DataView, from: number, to: number): Box[] {
  const out: Box[] = []
  for (let at = from; at + 8 <= to; ) {
    const size = v.getUint32(at)
    const wide = size === 1 && at + 16 <= to
    const length = wide ? Number(v.getBigUint64(at + 8)) : size === 0 ? to - at : size
    if (length < 8 || at + length > to) break
    out.push({ name: nameAt(v, at + 4), from: at + (wide ? 16 : 8), to: at + length })
    at += length
  }
  return out
}
const inside = (v: DataView, box: Box | undefined, ...path: string[]): Box | undefined => path.reduce<Box | undefined>((b, name) => b && boxes(v, b.from, b.to).find((x) => x.name === name), box)
const need = (box: Box | undefined): Box => {
  if (!box) throw unsupported()
  return box
}

/** 苹果的播放器看不到写明的，就当作开头有这么多采样是压缩时补的，自己丢掉（Apple TN2258） */
const PRIMING = 2112
/** 补白标记。光写剪辑表不够：没有它，苹果跳过写明的以后，又自己丢掉 2112 个（iOS 18 真机量过） */
const rollFor = (count: number) => [box('sgpd', u32(1 << 24), letters('roll'), u32(2, 1), Uint8Array.of(0xff, 0xff)), box('sbgp', u32(0), letters('roll'), u32(1, count, 1))]

/** 目录可能在开头，也可能在最后。只读每一块的开头，直到找到它 */
async function directory(file: Blob): Promise<DataView> {
  for (let at = 0; at + 8 <= file.size; ) {
    const v = await read(file, at, at + 16)
    if (v.byteLength < 8) break
    const size = v.getUint32(0)
    const length = size === 1 && v.byteLength >= 16 ? Number(v.getBigUint64(8)) : size === 0 ? file.size - at : size
    if (length < 8) break
    if (nameAt(v, 4) === 'moov') return read(file, at + (size === 1 ? 16 : 8), at + length)
    at += length
  }
  throw unsupported()
}

export async function openMp4(file: Blob): Promise<Cutter> {
  const v = await directory(file)
  const moov: Box = { name: 'moov', from: 0, to: v.byteLength }
  const track = need(boxes(v, moov.from, moov.to).find((b) => b.name === 'trak' && nameAt(v, (inside(v, b, 'mdia', 'hdlr')?.from ?? v.byteLength) + 8) === 'soun'))
  const mdhd = need(inside(v, track, 'mdia', 'mdhd'))
  const scale = v.getUint32(mdhd.from + (v.getUint8(mdhd.from) === 1 ? 20 : 12))
  const table = need(inside(v, track, 'mdia', 'minf', 'stbl'))
  const part = (name: string) => inside(v, table, name)
  const kind = need(part('stsd'))
  const format = new Uint8Array(v.buffer, v.byteOffset + kind.from, kind.to - kind.from).slice()

  // 每一块多大
  const stsz = need(part('stsz'))
  const [fixed, count] = [v.getUint32(stsz.from + 4), v.getUint32(stsz.from + 8)]
  // 边下边播的那种，声音不在这张表里
  if (!count || !scale) throw unsupported()
  const sizeOf = (n: number) => fixed || v.getUint32(stsz.from + 12 + n * 4)
  // 每一组从文件的哪里开始
  const wide = part('co64')
  const stco = need(wide ?? part('stco'))
  const groups = v.getUint32(stco.from + 4)
  const placeOf = (g: number) => (wide ? Number(v.getBigUint64(stco.from + 8 + g * 8)) : v.getUint32(stco.from + 8 + g * 4))
  // 每一组有几块：只写了从哪一组开始变
  const stsc = need(part('stsc'))
  const changes = v.getUint32(stsc.from + 4)
  const firstOf = new Uint32Array(groups + 1)
  for (let c = 0, n = 0; c < changes; c++) {
    const from = v.getUint32(stsc.from + 8 + c * 12) - 1
    const to = c + 1 < changes ? v.getUint32(stsc.from + 8 + (c + 1) * 12) - 1 : groups
    const each = v.getUint32(stsc.from + 12 + c * 12)
    for (let g = from; g < Math.min(to, groups); g++) {
      firstOf[g] = n
      n += each
    }
    firstOf[groups] = n
  }
  // 每一块多长
  const stts = need(part('stts'))
  const spans: { first: number; at: number; each: number }[] = []
  for (let i = 0, first = 0, at = 0; i < v.getUint32(stts.from + 4); i++) {
    const [n, each] = [v.getUint32(stts.from + 8 + i * 8), v.getUint32(stts.from + 12 + i * 8)]
    spans.push({ first, at, each })
    first += n
    at += n * each
  }
  const [firsts, ats] = [spans.map((s) => s.first), spans.map((s) => s.at)]
  // 播放器会跳过开头的一点点（压缩时补的），时间要跟着算
  const shift = editOf(v, moov, track, scale)
  const timeOf = (n: number) => {
    const s = spans[lastUpTo(firsts, n)] ?? { first: 0, at: 0, each: 1024 }
    return (s.at + (n - s.first) * s.each) / scale + shift
  }
  const blockAt = (second: number) => {
    const t = (second - shift) * scale
    const s = spans[Math.max(0, lastUpTo(ats, t))] ?? { first: 0, at: 0, each: 1024 }
    return Math.max(0, Math.min(count - 1, s.first + Math.floor((t - s.at) / Math.max(1, s.each))))
  }

  return {
    async cut(from, to, playing = false) {
      // 直接播放的从头切时，补白那几块也要带上，不然会从后面一点开始
      const [first, last] = [playing && from <= 0 ? 0 : blockAt(from), blockAt(to)]
      /** 挨着的一起读，隔得远的分开读 */
      const runs: { at: number; to: number; sizes: { at: number; size: number }[] }[] = []
      for (let g = lastUpTo(firstOf, first); g < groups && (firstOf[g] as number) <= last; g++) {
        let at = placeOf(g)
        for (let n = firstOf[g] as number; n < (firstOf[g + 1] as number) && n <= last; n++) {
          const size = sizeOf(n)
          if (n >= first) {
            const run = runs.at(-1)
            if (run && at >= run.to && at - run.to < 65536) {
              run.sizes.push({ at, size })
              run.to = at + size
            } else runs.push({ at, to: at + size, sizes: [{ at, size }] })
          }
          at += size
        }
      }
      const sizes = runs.flatMap((r) => r.sizes.map((x) => x.size))
      const data = new Uint8Array(sizes.reduce((sum, n) => sum + n, 0))
      let put = 0
      for (const run of runs) {
        const bytes = new Uint8Array((await read(file, run.at, run.to)).buffer)
        for (const { at, size } of run.sizes) {
          data.set(bytes.subarray(at - run.at, at - run.at + size), put)
          put += size
        }
      }
      const lengths = sizes.map((_, i) => spans[lastUpTo(firsts, first + i)]?.each ?? 1024)
      // 写明的和它会猜的一样多，看不看得懂的播放器都从同一处开始。最开头的照原文件写的来，不多丢。
      const skip = !playing
        ? undefined
        : first
          ? Math.min(
              PRIMING,
              lengths.reduce((sum, n) => sum + n, 0),
            )
          : Math.max(0, Math.round(-shift * scale))
      return { sound: new Blob([smallFile({ scale, format, sizes, lengths, skip }), data], { type: 'audio/mp4' }), at: timeOf(first) + (skip ?? 0) / scale, next: last < count - 1 ? timeOf(last + 1) : null }
    },
  }
}

const u32 = (...list: number[]): Uint8Array<ArrayBuffer> => {
  const v = new DataView(new ArrayBuffer(list.length * 4))
  for (const [i, n] of list.entries()) v.setUint32(i * 4, n)
  return new Uint8Array(v.buffer)
}
const letters = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
function box(name: string, ...parts: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 8))
  out.set(u32(out.length))
  out.set(letters(name), 4)
  let at = 8
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
/** 不缩放、不旋转 */
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]
/** 只有一条声音的 MP4 开头，后面直接接上声音 */
function smallFile({ scale, format, sizes, lengths, skip }: { scale: number; format: Uint8Array<ArrayBuffer>; sizes: number[]; lengths: number[]; skip?: number | undefined }): Uint8Array<ArrayBuffer> {
  const total = lengths.reduce((sum, n) => sum + n, 0)
  const heard = total - (skip ?? 0)
  const edit = skip === undefined ? [] : [box('edts', box('elst', u32(0, 1, heard, skip, 0x10000)))]
  const roll = skip === undefined ? [] : rollFor(sizes.length)
  /** 一样长的连着的几块写成一项 */
  const stts: number[] = []
  for (const each of lengths) {
    if (stts.at(-1) === each) (stts[stts.length - 2] as number)++
    else stts.push(1, each)
  }
  const build = (at: number) => {
    const table = box('stbl', box('stsd', format), box('stts', u32(0, stts.length / 2, ...stts)), box('stsc', u32(0, 1, 1, sizes.length, 1)), box('stsz', u32(0, 0, sizes.length), u32(...sizes)), box('stco', u32(0, 1, at)), ...roll)
    const media = box('mdia', box('mdhd', u32(0, 0, 0, scale, total, 0x55c40000)), box('hdlr', u32(0, 0), letters('soun'), u32(0, 0, 0), new Uint8Array(1)), box('minf', box('smhd', u32(0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), table))
    const track = box('trak', box('tkhd', u32(7, 0, 0, 1, 0, heard, 0, 0, 0, 0x01000000, ...MATRIX, 0, 0)), ...edit, media)
    const movie = box('moov', box('mvhd', u32(0, 0, 0, scale, heard, 0x10000, 0x01000000, 0, 0, ...MATRIX, 0, 0, 0, 0, 0, 0, 2)), track)
    const start = box('ftyp', letters('M4A '), u32(0), letters('M4A isomiso2'))
    const out = new Uint8Array(start.length + movie.length + 8)
    out.set(start)
    out.set(movie, start.length)
    out.set(u32(8 + sizes.reduce((sum, n) => sum + n, 0)), start.length + movie.length)
    out.set(letters('mdat'), start.length + movie.length + 4)
    return out
  }
  return build(build(0).length)
}
/** 剪辑表：从声音的哪里开始播。前面还可能先空一段 */
function editOf(v: DataView, moov: Box, track: Box, scale: number): number {
  const elst = inside(v, track, 'edts', 'elst')
  const mvhd = inside(v, moov, 'mvhd')
  if (!elst || !mvhd) return 0
  const movie = v.getUint32(mvhd.from + (v.getUint8(mvhd.from) === 1 ? 20 : 12)) || 1
  const long = v.getUint8(elst.from) === 1
  let empty = 0
  for (let i = 0; i < v.getUint32(elst.from + 4); i++) {
    const at = elst.from + 8 + i * (long ? 20 : 12)
    const length = long ? Number(v.getBigUint64(at)) : v.getUint32(at)
    const start = long ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4)
    if (start >= 0) return empty / movie - start / scale
    empty += length
  }
  return 0
}
