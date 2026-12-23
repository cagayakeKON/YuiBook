import { decodeText } from '@yuibook/importer'
import type { TextPack } from '@yuibook/shared'
import { markOf, matchIds } from './ids.ts'
import { readLrc, readMark } from './lrc.ts'
import { type LyricProblem, type Matched, matchLyrics, type SourceSentence, timeProblem } from './match.ts'

export type LyricReport = { ok: Matched; problem?: never } | { ok?: never; problem: LyricProblem }

/** 全书的句子从头排到尾，并记下哪些句子前面有整页的插图 */
export function sourceOf(packs: readonly TextPack[]): SourceSentence[] {
  const out: SourceSentence[] = []
  let picture = false
  const add = (id: string, text: string) => {
    out.push({ id, text, picture })
    picture = false
  }
  for (const { sentences, blocks } of packs) {
    if (!blocks) {
      for (const s of sentences) add(s.id, s.text)
      continue
    }
    const paragraphs = new Map<number, typeof sentences>()
    for (const s of sentences) paragraphs.set(s.paragraph, [...(paragraphs.get(s.paragraph) ?? []), s])
    for (const b of blocks) {
      if (b.type === 'image' && b.size === 'page') picture = true
      else if (b.type === 'text') for (const s of paragraphs.get(b.paragraph) ?? []) add(s.id, s.text)
    }
  }
  // 最后一句后面的插图
  if (picture) add('', '')
  return out
}

/** 再大就不是歌词了 */
const MOST_BYTES = 10_000_000
/** 自己存出去的按编号对，别处来的比文字 */
export async function checkLyrics(bytes: Uint8Array, packs: readonly TextPack[], duration: number | null): Promise<LyricReport> {
  const source = bytes.length > MOST_BYTES ? '' : decodeText(bytes)
  const lines = readLrc(source)
  const mark = readMark(source)
  const own = mark !== null && mark === (await markOf(packs)) ? matchIds(lines, packs) : null
  const found = own ? (timeProblem(lines, duration) ?? own) : matchLyrics(lines, sourceOf(packs), duration)
  return 'code' in found ? { problem: found } : { ok: found }
}
