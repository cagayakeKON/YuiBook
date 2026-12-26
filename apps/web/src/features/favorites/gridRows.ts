import type { FavoriteView } from '../../data/index.ts'

export interface SourceSegment {
  start: number
  source: string
  items: FavoriteView[]
}

export type MobileDualBlock = { type: 'pair-single'; left: SourceSegment; right: SourceSegment } | { type: 'full-single'; segment: SourceSegment } | { type: 'group'; segment: SourceSegment; pairs: FavoriteView[]; tail: FavoriteView | null }

/** 稳定来源键：同书按 bookId，外部应用按 by，自己添加/查询各自独立，不合并不同来源。 */
export function sourceKeyOf(v: Pick<FavoriteView, 'record'>): string {
  if (v.record.by) return `by:${v.record.by}`
  const s = v.record.source
  if (s.from === 'book') return `book:${s.bookId}`
  return `from:${s.from}`
}

/** 仅合并相邻的同一来源，绝不重排、不去重、不跨段合并。 */
export function segmentBySource(list: readonly FavoriteView[]): SourceSegment[] {
  const segments: SourceSegment[] = []
  for (const [i, v] of list.entries()) {
    const source = sourceKeyOf(v)
    const last = segments.at(-1)
    if (last && last.source === source) last.items.push(v)
    else segments.push({ start: i, source, items: [v] })
  }
  return segments
}

/**
 * 手机双列分组规则：
 * - 连续两个均只有 1 条且收藏类型相同（word/sentence/grammar）的来源段左右并排，各自保留封面书名；
 * - 不能配对的单条来源段独占通栏；
 * - 同来源多条共用一个书头，两两并排，奇数末条通栏且无中线。
 */
export function buildDualBlocks(list: readonly FavoriteView[]): MobileDualBlock[] {
  const segments = segmentBySource(list)
  const blocks: MobileDualBlock[] = []
  for (let i = 0; i < segments.length; i++) {
    const cur = segments[i]
    if (!cur) continue
    if (cur.items.length === 1) {
      const next = segments[i + 1]
      if (next && next.items.length === 1 && cur.items[0]?.kind === next.items[0]?.kind) {
        blocks.push({ type: 'pair-single', left: cur, right: next })
        i++
      } else {
        blocks.push({ type: 'full-single', segment: cur })
      }
    } else {
      const odd = cur.items.length % 2 === 1
      blocks.push({
        type: 'group',
        segment: cur,
        pairs: odd ? cur.items.slice(0, -1) : cur.items,
        tail: odd ? (cur.items.at(-1) ?? null) : null,
      })
    }
  }
  return blocks
}

/** 计算手机双列下每一视觉行包含的条目全局下标，供方向键按实际行列移动。 */
export function dualVisualRows(blocks: readonly MobileDualBlock[]): number[][] {
  const rows: number[][] = []
  for (const block of blocks) {
    if (block.type === 'pair-single') {
      rows.push([block.left.start, block.right.start])
    } else if (block.type === 'full-single') {
      rows.push([block.segment.start])
    } else {
      for (let i = 0; i < block.pairs.length; i += 2) {
        rows.push([block.segment.start + i, block.segment.start + i + 1])
      }
      if (block.tail) rows.push([block.segment.start + block.pairs.length])
    }
  }
  return rows
}

/** 按实际视觉行列响应方向键：通栏、奇数末条及跨书配对均自然可达。 */
export function stepInRows(key: string, at: number, rows: readonly (readonly number[])[]): number | null {
  const flat = rows.flat()
  const pos = flat.indexOf(at)
  if (pos < 0) return null
  if (key === 'ArrowRight') return flat[pos + 1] ?? null
  if (key === 'ArrowLeft') return flat[pos - 1] ?? null
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return null
  let r = -1
  let c = -1
  for (let i = 0; i < rows.length; i++) {
    const col = rows[i]?.indexOf(at) ?? -1
    if (col >= 0) {
      r = i
      c = col
      break
    }
  }
  if (r < 0) return null
  const targetRow = rows[key === 'ArrowDown' ? r + 1 : r - 1]
  if (!targetRow || targetRow.length === 0) return null
  return targetRow[Math.min(c, targetRow.length - 1)] ?? null
}
