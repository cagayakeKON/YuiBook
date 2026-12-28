/** 选词以后的解释、一句的操作栏放在哪里。只算位置，不碰画面 */
export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}
/** 离字、注音、选字的手柄和鼠标至少这么远 */
export const CLEAR = 10
/** 离屏幕边上 */
const EDGE = 12

/** 每一行连它上面的注音一起算 */
export const withRuby = (lines: readonly Box[], ruby: readonly Box[]): Box[] =>
  lines.map(({ left, right, top, bottom }) => {
    const high = bottom - top
    const own = ruby.filter((r) => r.right > left && r.left < right && r.bottom > top - high * 0.6 && r.bottom < top + high * 0.6)
    return { left, right, top: Math.min(top, ...own.map((r) => r.top)), bottom }
  })

/** 选中的字按排版顺序分成几块：换到下一栏、下一页就是新的一块 */
export function columnsOf(rects: readonly Box[]): Box[] {
  const out: Box[] = []
  for (const r of rects) {
    const now = out.at(-1)
    // 往上跳，就是到了另一栏的顶上。同一行里高低差一点不算
    if (!now || r.bottom < now.bottom - (r.bottom - r.top) * 1.5) out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })
    else {
      now.left = Math.min(now.left, r.left)
      now.right = Math.max(now.right, r.right)
      now.top = Math.min(now.top, r.top)
      now.bottom = Math.max(now.bottom, r.bottom)
    }
  }
  return out
}

export interface Placing {
  rects: readonly Box[]
  /** 手指或鼠标最后在哪里 */
  at?: { x: number; y: number } | undefined
  /** 选字的手柄、鼠标箭头在字的上下还占多少 */
  held?: { above: number; below: number }
  /** 书眉和播放条之间，正文真正看得见的地方 */
  area: Box
  /** 整个屏幕，去掉旁边的解释 */
  screen: Box
  /** 所在的那一栏正文。放得下就不伸到外面去 */
  column?: Box | undefined
  width: number
  /** 全部放开时有多高，和至少要有多高才看得到完整的一条 */
  height: number
  least: number
  /** 现在在哪一边。内容变高时，还放得下就不换边 */
  side?: 'above' | 'below' | undefined
}
export interface Placed {
  side: 'above' | 'below'
  left: number
  top: number
  /** 最高能到多高，再多就在里面滚 */
  room: number
}

const within = (box: Box, { x, y }: { x: number; y: number }, by = 6) => x >= box.left - by && x <= box.right + by && y >= box.top - by && y <= box.bottom + by
const seen = (box: Box, area: Box) => box.right > area.left && box.left < area.right && box.bottom > area.top && box.top < area.bottom

export function place({ rects, at, held = { above: 0, below: 0 }, area, screen, column, width, height, least, side }: Placing): Placed | null {
  const visible = columnsOf(rects).filter((c) => seen(c, screen))
  // 跨了两栏时，只看手指在的那一栏；不知道在哪里就看最后一栏
  const target = visible.find((c) => at && within(c, at)) ?? visible.at(-1)
  if (!target) return null
  const top = Math.max(target.top, area.top) - held.above - CLEAR
  const bottom = Math.min(target.bottom, area.bottom) + held.below + CLEAR
  const rooms = (box: Box, edge: number) => ({ above: top - box.top - edge, below: box.bottom - edge - bottom })
  /** 先照原来那一边，再下面，再上面；都放不下全部，就用地方大的 */
  const choose = (r: { above: number; below: number }): 'above' | 'below' | null => {
    if (side && r[side] >= Math.min(height, least)) return side
    if (r.below >= height) return 'below'
    if (r.above >= height) return 'above'
    const larger = r.below >= r.above ? 'below' : 'above'
    return r[larger] >= least ? larger : null
  }
  let room = rooms(area, 6)
  let to = choose(room)
  if (!to) {
    // 正文里放不下完整的一条，就盖住书眉或播放条
    room = rooms(screen, 8)
    to = choose(room)
  }
  // 选得太长，上下都没有地方：放在大的那一边，盖住选区的另一头，也要看得到完整的一条
  to ??= room.below >= room.above ? 'below' : 'above'
  const high = Math.max(room[to], Math.min(least, screen.bottom - screen.top - 16))
  const shown = Math.min(height, high)
  const lines = rects.filter((r) => r.left >= target.left - 1 && r.right <= target.right + 1 && r.top >= target.top - 1 && r.bottom <= target.bottom + 1)
  const line = (to === 'below' ? lines.at(-1) : lines[0]) ?? target
  const box = column && column.right - column.left >= width ? column : { left: screen.left + EDGE, right: screen.right - EDGE }
  const middle = (Math.max(line.left, screen.left) + Math.min(line.right, screen.right)) / 2
  return {
    side: to,
    left: Math.round(Math.max(box.left, Math.min(box.right - width, middle - width / 2))),
    top: Math.round(Math.max(screen.top + 8, Math.min(screen.bottom - 8 - shown, to === 'below' ? bottom : top - shown))),
    room: Math.floor(high),
  }
}

/** 译注优先放在原句下方。返回 null 时用底部速览，正文仍按原来的行宽排。 */
export function annotationTop(line: Pick<Box, 'top' | 'bottom'>, area: Pick<Box, 'top' | 'bottom'>, height: number): number | null {
  if (line.bottom <= area.top || line.top >= area.bottom) return null
  if (line.bottom + CLEAR + height <= area.bottom) return line.bottom + CLEAR
  if (line.top - CLEAR - height >= area.top) return line.top - CLEAR - height
  return null
}
