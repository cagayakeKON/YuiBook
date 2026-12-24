const TYPES: [string, (b: Uint8Array) => boolean][] = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8],
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50],
  ['image/gif', (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46],
  ['image/webp', (b) => b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45],
  ['image/svg+xml', (b) => /<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 2048)))],
]
export interface PictureInfo {
  type: string
  width: number
  height: number
}

/** 从开头的字节认出是什么图、有多大。认不出来的不能显示，返回 null */
export function pictureInfo(b: Uint8Array): PictureInfo | null {
  const type = TYPES.find(([, is]) => is(b))?.[0]
  if (!type) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const size = (width: number, height: number): PictureInfo => ({ type, width, height })
  if (type === 'image/png') return b.length >= 24 ? size(v.getUint32(16), v.getUint32(20)) : null
  if (type === 'image/gif') return b.length >= 10 ? size(v.getUint16(6, true), v.getUint16(8, true)) : null
  if (type === 'image/jpeg') {
    for (let i = 2; i + 4 <= b.length; ) {
      if (b[i] !== 0xff) i++
      else {
        const kind = b[i + 1] ?? 0
        // SOF0 到 SOF15，除了 DHT、JPG、DAC
        if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return i + 9 <= b.length ? size(v.getUint16(i + 7), v.getUint16(i + 5)) : null
        i += kind === 0xff ? 1 : (kind >= 0xd0 && kind <= 0xd9) || kind === 1 ? 2 : 2 + v.getUint16(i + 2)
      }
    }
    return null
  }
  if (type === 'image/webp') {
    const kind = String.fromCharCode(...b.subarray(12, 16))
    if (b.length < (kind === 'VP8L' ? 25 : 30)) return null
    if (kind === 'VP8X') return size(1 + v.getUint16(24, true) + ((b[26] ?? 0) << 16), 1 + v.getUint16(27, true) + ((b[29] ?? 0) << 16))
    if (kind === 'VP8L') {
      const n = v.getUint32(21, true)
      return size(1 + (n & 0x3fff), 1 + ((n >>> 14) & 0x3fff))
    }
    return size(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff)
  }
  const tag = /<svg[^>]*>/i.exec(new TextDecoder().decode(b.subarray(0, 4096)))?.[0] ?? ''
  const [, , w = '0', h = '0'] = /viewBox=["']\s*([\d.-]+)[\s,]+([\d.-]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag)?.slice(1) ?? []
  const side = (name: string) => Number(new RegExp(`\\s${name}=["']([\\d.]+)(?:px)?["']`, 'i').exec(tag)?.[1] ?? 0)
  return size(Math.round(side('width') || Number(w)), Math.round(side('height') || Number(h)))
}
