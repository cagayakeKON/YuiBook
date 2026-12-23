import { fingerprint, type TextPack } from '@yuibook/shared'
import type { LyricLine } from './lrc.ts'
import type { Matched } from './match.ts'

/** 导入时的原文的指纹。编号是按顺序给的，换一个版本的书，同一个编号可能是另一句，所以指纹一样才能信编号 */
export const markOf = (packs: readonly TextPack[]): Promise<string> => fingerprint(JSON.stringify(packs.flatMap((p) => p.sentences.map((s) => [s.id, s.text])).sort(([a = ''], [b = '']) => (a < b ? -1 : 1))))

/** 自己存出去的歌词，每行都写着是哪一句，不用比文字。有一行没写、写重了或者顺序乱了，就当成别处来的歌词 */
export function matchIds(lines: readonly LyricLine[], packs: readonly TextPack[]): Matched | null {
  const order = new Map(packs.flatMap((p) => p.sentences).map((s, i) => [s.id, i]))
  const starts: Record<string, number> = {}
  const ends: Record<string, number> = {}
  let last = 0
  for (const { id, at, text } of lines) {
    // 拆开的句子：c003-0012.2 也是 c003-0012 的
    const place = order.get(id?.replace(/\.\d+$/, '') ?? '')
    if (id === undefined || place === undefined || place < last) {
      if (text) return null
      continue
    }
    const known = text ? starts : ends
    if (id in known) return null
    known[id] = at
    last = place
  }
  const count = Object.keys(starts).length
  return count ? { starts, ends, lines: count, unsure: 0, pictures: { places: 0, lines: 0 } } : null
}
