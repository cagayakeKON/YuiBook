/** 书眉和播放条之间真正能读的部分。收起时保留两条边界，回滚露出按钮时位置不跳。 */
export interface Bounds {
  top: number
  bottom: number
}

export function readingArea(root: HTMLElement): Bounds {
  // 翻页的正文外还有一层裁切框，临时展开的解析则直接在阅读页里。
  const stage = root.closest('[data-reader-stage]') ?? root.parentElement
  const head = stage?.querySelector('[data-reader-header]')
  const bar = stage?.querySelector('[data-reader-player], [data-analysis-sheet]')
  const screen = window.visualViewport
  const top = screen?.offsetTop ?? 0
  const bottom = top + (screen?.height ?? innerHeight)
  const track = root.matches('[data-reader-track][data-scroll]') ? root.getBoundingClientRect() : null
  return {
    top: Math.max(top, track?.top ?? top, head?.getBoundingClientRect().bottom ?? top),
    bottom: Math.min(bottom, track?.bottom ?? bottom, bar?.getBoundingClientRect().top ?? bottom),
  }
}

export const intersects = (area: Bounds, row: Bounds): boolean => row.bottom > area.top && row.top < area.bottom

/** 计算元素（含注音 rt）在指定水平范围内的纵向边界；翻页时可传入当前页宽，排除跨到下一页的片段 */
export function elementBounds(el: Element | null | undefined, within?: { left: number; right: number }): Bounds | null {
  if (!el) return null
  const rects = [...el.getClientRects(), ...[...el.querySelectorAll('rt')].flatMap((rt) => [...rt.getClientRects()])].filter((r) => r.width > 0 && r.height > 0 && (!within || (r.right > within.left && r.left < within.right)))
  if (!rects.length) return null
  return { top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) }
}

/**
 * 计算正文应滚动（或平移）的纵向距离，使当前句（以及超长句中轻点的锚点词）完整落在书眉和底部面板之间。
 * 返回正数表示内容需要向上移（scrollTop 增加），负数表示内容需要向下移。
 */
export function revealOffset(area: Bounds, line: Bounds, word: Bounds | null = null, margin = { top: 8, bottom: 20 }): number {
  const high = area.top + margin.top
  const low = Math.max(high + 1, area.bottom - margin.bottom)
  const { top, bottom } = line
  if (bottom - top <= low - high) {
    return top < high ? top - high : Math.max(0, Math.min(bottom - low, top - high))
  }
  if (word) {
    if (word.top >= high && word.bottom <= low) {
      // 词已在眼前；若底部面板拉矮使句尾下方出现空位，温和拉回部分句首，绝不把词推下去
      if (top < high && bottom < low) return Math.max(top - high, bottom - low)
      return 0
    }
    if (word.top < high) return word.top - high
    return Math.min(word.top - high, Math.max(top - high, word.bottom - low))
  }
  return top < high ? top - high : Math.max(0, Math.min(bottom - low, top - high))
}

/** 只按排版顺序查滚动层。二分越过屏幕上方的文字，长章也不用逐句量到末尾。 */
export function readingIndex(area: Bounds, rows: readonly (Bounds | Element)[], selected: number, plate: boolean): number {
  const at = (i: number) => {
    const row = rows[i]
    return row && ('getBoundingClientRect' in row ? row.getBoundingClientRect() : row)
  }
  const current = at(selected)
  if (current && intersects(area, current)) return selected
  if (plate) return -1
  let start = 0
  let end = rows.length
  while (start < end) {
    const middle = Math.floor((start + end) / 2)
    if ((at(middle)?.bottom ?? 0) <= area.top) start = middle + 1
    else end = middle
  }
  let best = -1
  let overlap = 0
  for (let i = start; i < rows.length; i++) {
    const box = at(i)
    if (!box || box.top >= area.bottom) break
    if (box.top >= area.top && box.bottom <= area.bottom) return i
    const visible = Math.min(area.bottom, box.bottom) - Math.max(area.top, box.top)
    if (visible > overlap) {
      best = i
      overlap = visible
    }
  }
  return best
}
