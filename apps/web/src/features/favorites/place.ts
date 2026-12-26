/** 一条收藏，和它离列表最上面有多远 */
export interface HeldRow {
  id: string
  top: number
}

/** 放回去时，至少要露出这么多 */
const LEAST = 44

/**
 * 重新排版时先放回谁：指定的那一条还在眼前就是它，不在就是最上面完整的第一条。
 * 其余的按离它多远排在后面，它被删掉时用得上。
 */
export function anchors(rows: readonly HeldRow[], height: number, prefer: string | null): HeldRow[] {
  const seen = rows.filter((r) => r.top > -LEAST && r.top < height)
  const first = seen.findIndex((r) => r.id === prefer)
  const at =
    first >= 0
      ? first
      : Math.max(
          0,
          seen.findIndex((r) => r.top >= 0),
        )
  return seen
    .map((r, i) => ({ r, far: Math.abs(i - at) }))
    .sort((a, b) => a.far - b.far)
    .map(({ r }) => r)
}
/** 转过屏幕以后，原来的高度可能已经在画面外面，收回到看得见的地方。还看得见的一点都不动 */
export const within = (top: number, size: number, height: number): number => (top <= height - LEAST ? top : Math.max(0, height - size - 24))

const activeRoot = (scroller?: HTMLElement | null): ParentNode => scroller ?? document.querySelector<HTMLElement>('main [data-scroller]:not([data-preview])') ?? document
const cards = (scroller?: HTMLElement | null) => [...activeRoot(scroller).querySelectorAll<HTMLElement>('[data-card]')]
export const cardOf = (id: string, scroller?: HTMLElement | null): HTMLElement | null => activeRoot(scroller).querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`)
/** 一条里接住焦点的：平时是「详情」，选多条时是这一条自己 */
export const focusOf = (id: string, scroller?: HTMLElement | null): HTMLElement | null => cardOf(id, scroller)?.querySelector<HTMLElement>('[data-key]') ?? null
/**
 * 停下来时眼前有哪几条，那时滚到了哪里、列表多宽。
 * 转过屏幕时，等轮到我们量，宽度已经变了、字已经重新折过行，这时量的不算，用变以前记下的。
 * placed 是照着它放回去的：排得宽了，整张列表都在眼前，那一条到不了原来的高度；
 * 只要手没有再滚过，排窄了还照它放，不会回到最上面。
 */
let held: { scroller: HTMLElement; rows: HeldRow[]; at: number; width: number; placed: boolean } | null = null
/** 眼前有哪几条，各在什么高度 */
export function look(scroller: HTMLElement | null, prefer: string | null): HeldRow[] {
  if (!scroller) return []
  if (held?.scroller === scroller && (!prefer || prefer === held.rows[0]?.id) && held.rows.some((r) => cardOf(r.id, scroller))) if (held.width !== scroller.clientWidth || (held.placed && Math.abs(scroller.scrollTop - held.at) <= 1)) return held.rows
  const { top, height } = scroller.getBoundingClientRect()
  return anchors(
    cards(scroller).map((c) => ({ id: c.dataset.card ?? '', top: c.getBoundingClientRect().top - top })),
    height,
    prefer,
  )
}

/** 停下来时记住 */
export function remember(scroller: HTMLElement, prefer: string | null): void {
  const rows = look(scroller, prefer)
  if (rows !== held?.rows) held = { scroller, rows, at: scroller.scrollTop, width: scroller.clientWidth, placed: false }
}

/** 屏幕外的行进来以后高度才是真的，字体也可能晚到，所以接着看这么久 */
const SETTLE = 600
let stop = () => {}
/**
 * 把还在的第一条放回原来的高度，看着它停稳。这时手一碰、键一按就不再动。
 * slack 是停在最上面时，它差这么一点也不用动。
 */
export function putBack(scroller: HTMLElement | null, rows: HeldRow[], slack = 0): HeldRow | null {
  stop()
  const row = rows.find((r) => cardOf(r.id, scroller))
  if (!row || !scroller) return null
  if (slack && scroller.scrollTop <= 1) {
    const now = (cardOf(row.id, scroller)?.getBoundingClientRect().top ?? 0) - scroller.getBoundingClientRect().top
    if (Math.abs(now - row.top) <= slack) return row
  }
  const until = performance.now() + SETTLE
  let live = true
  const off = () => {
    live = false
    for (const type of ['wheel', 'touchstart', 'pointerdown'] as const) scroller.removeEventListener(type, off)
    removeEventListener('keydown', off, true)
  }
  const settle = () => {
    if (!live) return
    const box = cardOf(row.id, scroller)?.getBoundingClientRect()
    if (!box || !scroller.isConnected) return off()
    const area = scroller.getBoundingClientRect()
    const gap = box.top - area.top - within(row.top, box.height, area.height)
    if (Math.abs(gap) > 0.5) scroller.scrollTop += gap
    held = { scroller, rows, at: scroller.scrollTop, width: scroller.clientWidth, placed: true }
    if (performance.now() < until) requestAnimationFrame(settle)
    else off()
  }
  for (const type of ['wheel', 'touchstart', 'pointerdown'] as const) scroller.addEventListener(type, off, { passive: true })
  addEventListener('keydown', off, true)
  stop = off
  settle()
  return row
}

/** 离开前记下翻到了哪里。在最上面就不记哪一条：回来时新加的也在眼前 */
export const spotOf = (scroller: HTMLElement | null): HeldRow[] => (scroller && scroller.scrollTop > 1 ? look(scroller, null) : [])
/** 回到记下的地方 */
export function backTo(scroller: HTMLElement | null, spot: HeldRow[]): void {
  held = null
  if (!scroller || putBack(scroller, spot)) return
  scroller.scrollTop = 0
}
/** 不在眼前的翻到眼前，已经看得见的不动 */
export function reveal(scroller: HTMLElement | null, id: string): void {
  const card = cardOf(id, scroller)
  if (!card || !scroller) return
  stop()
  held = null
  const [box, area] = [card.getBoundingClientRect(), scroller.getBoundingClientRect()]
  if (box.top < area.top) scroller.scrollTop += box.top - area.top - 8
  else if (box.bottom > area.bottom - 20) scroller.scrollTop += box.bottom - area.bottom + 20
}
