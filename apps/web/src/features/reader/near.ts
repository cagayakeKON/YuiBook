import { type RefObject, useEffect, useState } from 'react'
import type { Chapter, ChapterBlock } from '../../data/index.ts'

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

/**
 * 竖屏翻页时点开一句，只画它附近的几段。整章重排一次在 iPad 的内核里要 0.3 秒，
 * 这样只要几十毫秒，而且翻页的那一章不用动。快滚到头时再补上一截。
 */
export function useNear(root: RefObject<HTMLElement | null>, chapter: Chapter, sentence: number, active: boolean): Range | null {
  const [range, setRange] = useState<Range | null>(null)
  const { id, blocks } = chapter
  const at = active && blocks ? blockOf(blocks, sentence) : -1
  const wanted = at < 0 || !blocks ? null : range?.chapter === id && at >= range.from && at < range.to ? range : reach(blocks, { chapter: id, from: at, to: at + 1 })
  if (wanted !== range) setRange(wanted)
  useEffect(() => {
    const el = root.current
    if (!el || !wanted || !blocks) return
    const scrolled = () => {
      const up = wanted.from > 0 && el.scrollTop < innerHeight
      const down = wanted.to < blocks.length && el.scrollHeight - el.clientHeight - el.scrollTop < innerHeight * 1.4
      if (up || down) setRange(reach(blocks, wanted, up ? BEFORE : 0, down ? AFTER : 0))
    }
    el.addEventListener('scroll', scrolled, { passive: true })
    return () => el.removeEventListener('scroll', scrolled)
  }, [root, wanted, blocks])
  return wanted
}
