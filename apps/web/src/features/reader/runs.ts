import { type ChapterBlock, recutIn } from '../../data/index.ts'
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
/** 超过这么多份的长章启用有界挂载窗口，短章保持全挂简单路径 */
export const WINDOW_THRESHOLD = 12
/** 翻页无缓存远跳及后台补测时每批同时测量的块数上限 */
export const MEASURE_BATCH = 4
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

/** 全书的第几句在哪一份里。按句序二分，不在这一章是 -1 */
export function runWith(runs: readonly Run[], sentence: number): number {
  if (sentence < 0 || !runs.length) return -1
  let lo = 0
  let hi = runs.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const r = runs[mid] as Run
    if (r.first < 0) {
      // 罕见：纯图块没有句号，回退线性查找避免跳过有效区间
      return runs.findIndex((x) => x.first >= 0 && x.first <= sentence && x.last >= sentence)
    }
    if (sentence < r.first) hi = mid - 1
    else if (sentence > r.last) lo = mid + 1
    else return mid
  }
  return -1
}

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

/** 翻页时，第几栏到第几栏（含）上有哪几份。支持只知道一段的 starts 数组：从第 lo 份起，到第一个不知道的为止 */
export function rangeOn(starts: readonly (Start | undefined)[], first: number, last: number, lo = 0): Range {
  let from = lo
  let to = lo
  while (to < starts.length && starts[to] !== undefined) to++
  const limit = to
  for (let i = lo + 1; i < limit; i++) {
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

/** 按当前页与前后缓冲页数计算翻页有界窗口（按完整块边界对齐，保证当前页前后各 marginPages 页均常驻） */
export function windowForPage(starts: readonly (Start | undefined)[], total: number, page: number, columns: number, marginPages = 2, lo = 0): Range {
  if (!total) return { from: 0, to: 0 }
  const firstCol = (page - marginPages) * columns
  const lastCol = (page + marginPages) * columns + columns - 1
  const base = rangeOn(starts, firstCol, lastCol, lo)
  if (base.to <= base.from) return { from: lo, to: Math.min(total, lo + 1) }
  return { from: Math.max(0, base.from), to: Math.min(total, base.to) }
}

/** 合并需要固定保留的块索引（选区、焦点、当前展开/高亮/朗读句或首页扉页），防止回收破坏交互 */
export function mergePinned(base: Range, pins: readonly number[], total: number): { range: Range; extra: number[] } {
  const extra: number[] = []
  let { from, to } = base
  for (const idx of pins) {
    if (idx < 0 || idx >= total) continue
    if (idx >= from && idx < to) continue
    // 紧邻窗口 2 块以内直接并入连续区间，远处固定块单独挂载避免把整章撑开
    if (idx >= from - 2 && idx < from) from = idx
    else if (idx >= to && idx <= to + 1) to = idx + 1
    else if (!extra.includes(idx)) extra.push(idx)
  }
  extra.sort((a, b) => a - b)
  return { range: { from, to }, extra }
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

const HAN = /[\p{Script=Han}々〆ヶ]/u
/** 正文与插图布局指纹（32位 FNV-1a）：同长度改字、注音改动或同块数图片尺寸变化均会改变指纹 */
export function contentHash(blocks: readonly ChapterBlock[]): string {
  let h = 0x811c9dc5
  const mix = (n: number) => {
    h ^= n & 0xffff
    h = Math.imul(h, 0x01000193) >>> 0
  }
  const mixStr = (s: string) => {
    mix(s.length)
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i))
  }
  mix(blocks.length)
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as ChapterBlock
    if (b.type === 'text') {
      mix(1)
      mixStr(b.style)
      mix(b.sentences.length)
      for (let j = 0; j < b.sentences.length; j++) {
        const s = b.sentences[j]
        if (!s) continue
        mixStr(s.text)
        mix(s.marks.length)
        for (let k = 0; k < s.marks.length; k++) {
          const m = s.marks[k]
          if (!m) continue
          mix(m.at[0])
          mix(m.at[1])
          mixStr(m.type)
          if (m.value) mixStr(m.value)
        }
        // AI 重新切过、带着新读音的汉字：注音变了，排版也会变。只有假名的不变
        if (recutIn(s))
          for (const { at, reading } of s.words) {
            if (!reading || !HAN.test(s.text.slice(...at)) || s.cut?.some((w) => w.reading === reading && w.at.join() === at.join())) continue
            mix(at[0])
            mixStr(reading)
          }
      }
    } else if (b.type === 'image') {
      mix(2)
      mixStr(b.file)
      mixStr(b.size)
      mix(Math.round(b.width))
      mix(Math.round(b.height))
    } else {
      mix(3)
    }
  }
  return h.toString(36)
}

/** 一栏里的字有多宽。左右留白不一样、一栏的字一样宽时，断行就一样 */
export const textWidth = (layout: ReaderLayout): number => layout.width / (layout.two ? 2 : 1) - layout.pad * 2

/**
 * 排版和正文的样子（r3）。写的是会改变断行、分栏的每一样：资料空间、一栏的字有多宽多高、字号、行距、几栏、字体和注音、正文和插图、在哪里断开。
 * 版心左右的留白、离上边多远、一屏有多宽都不写：它们只改变画在哪里，不改变第几栏、多高。所以解析的宽度变了、一栏的字没有变宽，还能接着用。
 * 换算成像素的事每次都重新做，用之前还要和画出来的核对。纯配色变化不触发重排
 */
export const lookOf = (layout: ReaderLayout, style: string, runs: readonly Run[], extra?: { space?: string; content?: string }): string =>
  ['r3', extra?.space ?? '', textWidth(layout), layout.height, layout.side ? 'side' : 'tall', layout.fontSize, layout.lineHeight, layout.two ? 2 : 1, style, extra?.content ?? '', runs.map((r) => `${r.to}:${Math.round(r.size)}`).join()].join('/')

/**
 * 往下滚时会改变每一份高度的几样。屏幕多宽、右边一栏多宽都不写：两边的留白会让出来，一行的字一样宽，开合解析就不用重新换行。
 * 整页的图跟着外面的宽度变，画出来以后按实际的高度算。
 */
export const scrollLookOf = (layout: ReaderLayout, style: string, content: string): string => ['scroll', textWidth(layout), layout.fontSize, layout.lineHeight, style, content].join('/')
