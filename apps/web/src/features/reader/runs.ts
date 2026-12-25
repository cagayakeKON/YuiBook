import type { ChapterBlock } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'

/**
 * 一章拆成一小份一小份来画。
 *
 * 翻页时整章排成很多栏。iPad 的内核只要多一段字，整章就要重新分栏一次，长的一章要半秒。
 * 所以每一份自己分栏，从上一份停下的那一栏、那个高度接着往下排，画出来和整章一起排的一样，
 * 但每加一份只排这一份，不碰已经在眼前的字。
 */
export interface Run {
  /** 第一块的编号 */
  key: string
  /** 第几块到第几块（不含） */
  from: number
  to: number
  /** 里面从全书的第几句到第几句（含）。只有图的是 -1 */
  first: number
  last: number
  /** 大约多少个词 */
  size: number
}
/** 一份从哪一栏、多高的地方开始。栏从这一章的最左边数起，扉页也占位置 */
export interface Start {
  column: number
  top: number
}
/** 画着第几份到第几份（不含） */
export interface Range {
  from: number
  to: number
}

/** 一份大约这么多个词：iPad 横屏的一两页 */
const SIZE = 300
const PICTURE = 40
const sizeOf = (b: ChapterBlock): number => (b.type === 'text' ? b.sentences.reduce((n, s) => n + Math.max(s.words.length, s.text.length / 4), 0) : b.type === 'image' ? PICTURE : 1)
/** 上下都没有空，也不和旁边连着走的段落。只在这样的两段中间断开，断开的地方才和连着排一样 */
const plain = (b: ChapterBlock | undefined): boolean => b?.type === 'text' && b.style !== 'heading'

/** keep 是上一次每一份开头的那一块：改了一句以后照原来的地方断开，别的几份不用重画 */
export function splitRuns(blocks: readonly ChapterBlock[], keep?: ReadonlySet<string>): Run[] {
  const runs: Run[] = []
  let from = 0
  let size = 0
  const cut = (to: number) => {
    const mine = blocks.slice(from, to)
    const sentences = mine.flatMap((b) => (b.type === 'text' ? b.sentences : []))
    runs.push({ key: mine[0]?.key ?? 'empty', from, to, first: sentences[0]?.index ?? -1, last: sentences.at(-1)?.index ?? -1, size })
    from = to
    size = 0
  }
  blocks.forEach((b, i) => {
    if (i > from && plain(blocks[i - 1]) && plain(b) && (keep ? keep.has(b.key) : size >= SIZE)) cut(i)
    size += sizeOf(b)
  })
  cut(blocks.length)
  return runs
}
/** 全书的第几句在哪一份里。不在这一章是 -1 */
export const runWith = (runs: readonly Run[], sentence: number): number => (sentence < 0 ? -1 : runs.findIndex((r) => r.first >= 0 && r.first <= sentence && r.last >= sentence))

/** 往下滚时先画的几份：停着的那一句前面够半屏，后面够一屏 */
export function rangeAround(runs: readonly Run[], at: number, before = 160, after = 600): Range {
  let from = Math.max(0, at)
  let to = from + 1
  const here = runs[from]?.size ?? 0
  // 不知道那一句在这一份的什么地方，所以两边都从这一份的边上算起
  for (let left = before; from > 0 && left > 0; ) left -= runs[--from]?.size ?? 0
  for (let left = after - Math.min(here, after) / 2; to < runs.length && left > 0; ) left -= runs[to++]?.size ?? 0
  return { from, to }
}
/** 翻页时，第几栏到第几栏（含）上有哪几份 */
export function rangeOn(starts: readonly Start[], first: number, last: number): Range {
  let from = 0
  let to = starts.length
  for (let i = 1; i < starts.length; i++) {
    const s = starts[i] as Start
    // 正好从这一栏的顶上开始，前一份就不在这一栏里
    if (s.column < first || (s.column === first && s.top === 0)) from = i
    if (s.column > last) {
      to = i
      break
    }
  }
  return { from, to }
}
/** 第几栏到第几栏（含）上的字都画好了没有。start 是画着的第一份从哪里开始，end 是最后一份停在哪里 */
export const covers = ({ from, to }: Range, total: number, start: Start | undefined, end: Start | undefined, first: number, last: number): boolean => {
  if (to <= from) return false
  const headed = from === 0 || (!!start && (start.column < first || (start.column === first && start.top === 0)))
  return headed && (to >= total || (!!end && end.column > last))
}
/** 接着画哪一份：眼前的后面先画，前面跟上。toward 是正在等着翻过去的方向 */
export function grown({ from, to }: Range, total: number, turn: number, toward = 0): Range {
  const back = from > 0 && (to >= total || toward < 0 || (toward === 0 && turn % 3 === 2))
  return back ? { from: from - 1, to } : { from, to: Math.min(total, to + 1) }
}

/** 排版和正文的样子。一样的话，每一份的位置也一样。style 是字体、注音这些设置 */
export const lookOf = (layout: ReaderLayout, style: string, runs: readonly Run[]): string => ['r1', layout.width, layout.height, layout.top, layout.pad, layout.fontSize, layout.lineHeight, layout.two ? 2 : 1, style, runs.map((r) => `${r.to}:${Math.round(r.size)}`).join()].join('/')
