import type { ChapterBlock } from '../../data/index.ts'

/** 一章里从第几块到第几块（不含）。到了章末，to 就是无穷大，之后改了原文也不会漏 */
export interface Range {
  chapter: string
  from: number
  to: number
}
/** 往前、往后各准备多少个字，大约是平板竖屏的一屏半和两屏半 */
const BEFORE = 900
const AFTER = 1500
const PICTURE = 400

export const sizeOf = (b: ChapterBlock): number => (b.type === 'text' ? b.sentences.reduce((n, s) => n + s.text.length, 0) : b.type === 'image' ? PICTURE : 0)
export const blockOf = (blocks: readonly ChapterBlock[], sentence: number): number => blocks.findIndex((b) => b.type === 'text' && b.sentences.some((s) => s.index === sentence))
/** 从 [from, to) 再往前、往后伸出这么多字 */
export function reach(blocks: readonly ChapterBlock[], { chapter, from, to }: Range, before = BEFORE, after = AFTER): Range {
  let a = from
  for (let left = before; a > 0 && left > 0; ) left -= sizeOf(blocks[--a] as ChapterBlock)
  let b = to
  for (let left = after; b < blocks.length && left > 0; ) left -= sizeOf(blocks[b++] as ChapterBlock)
  return { chapter, from: a, to: b >= blocks.length ? Number.POSITIVE_INFINITY : b }
}
