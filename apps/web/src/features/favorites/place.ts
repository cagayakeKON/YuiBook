/** 一条收藏，和它离列表最上面有多远 */
export interface HeldRow {
  id: string
  top: number
}

/** 放回去时，至少要露出这么多 */
const LEAST = 44

/**
 * 重新排版时先放回谁：指定的那一条还在眼前就是它，不在就是标题栏下面的第一条。head 是标题栏的下边。
 * 其余的按离它多远排在后面，它被删掉时用得上。
 */
export function anchors(rows: readonly HeldRow[], height: number, prefer: string | null, head: number): HeldRow[] {
  const seen = rows.filter((r) => r.top > -LEAST && r.top < height)
  const first = seen.findIndex((r) => r.id === prefer)
  const at =
    first >= 0
      ? first
      : Math.max(
          0,
          seen.findIndex((r) => r.top >= head),
        )
  return seen
    .map((r, i) => ({ r, far: Math.abs(i - at) }))
    .sort((a, b) => a.far - b.far)
    .map(({ r }) => r)
}
/** 转过屏幕以后，原来的高度可能已经在画面外面，收回到看得见的地方。还看得见的一点都不动 */
export const within = (top: number, size: number, height: number, head: number): number => (top <= height - LEAST ? top : Math.max(head, height - size - 24))

const cards = () => [...document.querySelectorAll<HTMLElement>('main [data-card]')]
export const cardOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`main [data-card="${CSS.escape(id)}"]`)
/** 一条里接住焦点的：平时是「详情」，选多条时是这一条自己 */
export const focusOf = (id: string): HTMLElement | null => cardOf(id)?.querySelector<HTMLElement>('[data-key]') ?? null
/** 现在最多排了几栏。单词排得下的栏数，长的句子不一定排得下 */
export const shownColumns = (): number => Math.max(1, ...[...document.querySelectorAll('main [data-columns]')].map((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length))
/** 标题栏的下边，离列表最上面多远。翻下去以后它只剩一行 */
const headOf = (scroller: HTMLElement): number => Math.max(0, (scroller.querySelector('[data-stuck]')?.getBoundingClientRect().bottom ?? 0) - scroller.getBoundingClientRect().top)

export const heldAt = (scroller: HTMLElement | null, id: string): HeldRow | null => {
  const card = cardOf(id)
  return card && scroller && { id, top: card.getBoundingClientRect().top - scroller.getBoundingClientRect().top }
}
/** 眼前有哪几条，各在什么高度 */
export function look(scroller: HTMLElement | null, prefer: string | null): HeldRow[] {
  if (!scroller) return []
  const { top, height } = scroller.getBoundingClientRect()
  return anchors(
    cards().map((c) => ({ id: c.dataset.card ?? '', top: c.getBoundingClientRect().top - top })),
    height,
    prefer,
    headOf(scroller),
  )
}

/** 屏幕外的行进来以后高度才是真的，字体也可能晚到，所以接着看这么久 */
const SETTLE = 600
let stop = () => {}
/** 把还在的第一条放回原来的高度，看着它停稳。这时手一碰、键一按就不再动 */
export function putBack(scroller: HTMLElement | null, rows: readonly HeldRow[]): HeldRow | null {
  stop()
  const row = rows.find((r) => cardOf(r.id))
  if (!row || !scroller) return null
  const head = headOf(scroller)
  const until = performance.now() + SETTLE
  let live = true
  const off = () => {
    live = false
    for (const type of ['wheel', 'touchstart', 'pointerdown'] as const) scroller.removeEventListener(type, off)
    removeEventListener('keydown', off, true)
  }
  const settle = () => {
    if (!live) return
    const box = cardOf(row.id)?.getBoundingClientRect()
    if (!box || !scroller.isConnected) return off()
    const area = scroller.getBoundingClientRect()
    const gap = box.top - area.top - within(row.top, box.height, area.height, head)
    if (Math.abs(gap) > 0.5) scroller.scrollTop += gap
    if (performance.now() < until) requestAnimationFrame(settle)
    else off()
  }
  for (const type of ['wheel', 'touchstart', 'pointerdown'] as const) scroller.addEventListener(type, off, { passive: true })
  addEventListener('keydown', off, true)
  stop = off
  settle()
  return row
}
