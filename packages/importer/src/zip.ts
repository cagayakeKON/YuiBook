import { FlateErrorCode, inflateSync } from 'fflate'
import { decodeAs } from './decode.ts'
import { ImportProblem } from './types.ts'

export interface Limits {
  /** 压缩包本身、解开以后、文件数 */
  file: number
  unpacked: number
  count: number
}
const MB = 1024 * 1024
export const LIMITS: Limits = { file: 200 * MB, unpacked: 500 * MB, count: 5000 }

export interface Zip {
  names: string[]
  /** 先按原样找，再忽略大小写和写法的差别找。返回真正的名字 */
  find(name: string): string | null
  read(name: string): Uint8Array<ArrayBuffer> | null
}

const u16 = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8)
const u32 = (b: Uint8Array, i: number) => (u16(b, i) | (u16(b, i + 2) << 16)) >>> 0
const loose = (name: string) => name.normalize('NFC').toLowerCase()
const corrupt = new Set<number>([FlateErrorCode.UnexpectedEOF, FlateErrorCode.InvalidBlockType, FlateErrorCode.InvalidLengthLiteral, FlateErrorCode.InvalidDistance])

/** 有的老工具不用 UTF-8 写文件名 */
function nameOf(bytes: Uint8Array): string {
  return decodeAs(bytes, 'utf-8') ?? new TextDecoder('shift_jis').decode(bytes)
}

/**
 * 先只读压缩包的清单，检查数量和大小，要用哪个文件再解开哪个。
 * 名字只用来在包里查找，不会写到硬盘上。
 */
export function openZip(bytes: Uint8Array<ArrayBuffer>, limits: Limits = LIMITS): Zip {
  if (bytes.length > limits.file) throw new ImportProblem('tooBig', 'file')
  let end = bytes.length - 22
  while (end >= 0 && end > bytes.length - 22 - 65536 && u32(bytes, end) !== 0x06054b50) end--
  if (end < 0 || u32(bytes, end) !== 0x06054b50) throw new ImportProblem('broken', 'zip')
  const count = u16(bytes, end + 10)
  if (count > limits.count) throw new ImportProblem('tooBig', 'count')

  const entries = new Map<string, { at: number; packed: number; size: number; method: number }>()
  const names = new Map<string, string>()
  let total = 0
  for (let i = 0, p = u32(bytes, end + 16); i < count; i++) {
    if (u32(bytes, p) !== 0x02014b50) throw new ImportProblem('broken', 'zip')
    const [length, extra, comment] = [u16(bytes, p + 28), u16(bytes, p + 30), u16(bytes, p + 32)]
    const name = nameOf(bytes.subarray(p + 46, p + 46 + length)).replaceAll('\\', '/')
    const size = u32(bytes, p + 24)
    total += size
    if (total > limits.unpacked) throw new ImportProblem('tooBig', 'unpacked')
    if (!name.endsWith('/') && !entries.has(name)) {
      entries.set(name, { at: u32(bytes, p + 42), packed: u32(bytes, p + 20), size, method: u16(bytes, p + 10) })
      if (!names.has(loose(name))) names.set(loose(name), name)
    }
    p += 46 + length + extra + comment
  }
  const find = (name: string) => (entries.has(name) ? name : (names.get(loose(name)) ?? null))
  return {
    names: [...entries.keys()],
    find,
    read(name) {
      const e = entries.get(find(name) ?? '')
      if (!e || u32(bytes, e.at) !== 0x04034b50) return null
      const from = e.at + 30 + u16(bytes, e.at + 26) + u16(bytes, e.at + 28)
      const packed = bytes.subarray(from, from + e.packed)
      if (e.method === 0) return packed.slice()
      if (e.method !== 8) return null
      // 只给清单里写的大小，分配内存失败时要让调用方知道。
      const out = new Uint8Array(e.size)
      try {
        return inflateSync(packed, { out })
      } catch (error) {
        if (error instanceof Error && 'code' in error && typeof error.code === 'number' && corrupt.has(error.code)) return null
        throw error
      }
    },
  }
}

/** 把页面里写的相对地址换成包里的名字和 # 后面的位置。外面的网址返回 null */
export function resolve(from: string, href: string): { path: string; id: string } | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')) return null
  const [rest = '', id = ''] = href.split('#')
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s)
    } catch (error) {
      if (error instanceof URIError) return s
      throw error
    }
  }
  const target = decode(rest.split('?')[0] ?? '')
  if (!target) return { path: from, id: decode(id) }
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const p of target.split('/')) {
    if (p === '..') parts.pop()
    else if (p && p !== '.') parts.push(p)
  }
  return { path: parts.join('/'), id: decode(id) }
}
