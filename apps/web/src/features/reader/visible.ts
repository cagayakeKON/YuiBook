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
  return {
    top: Math.max(top, head?.getBoundingClientRect().bottom ?? top),
    bottom: Math.min(bottom, bar?.getBoundingClientRect().top ?? bottom),
  }
}

export const intersects = (area: Bounds, row: Bounds): boolean => row.bottom > area.top && row.top < area.bottom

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
