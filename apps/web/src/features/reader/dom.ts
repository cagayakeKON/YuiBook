import { type Run, runWith } from './runs.ts'

/** 正文是普通的文字，位置要直接从页面上量 */
export const sentenceOf = (root: ParentNode, index: number, runs?: readonly Run[]): HTMLElement | null => {
  if (index < 0) return null
  if (runs?.length) {
    const r = runWith(runs, index)
    if (r >= 0) {
      const runEl = root.querySelector(`[data-run="${CSS.escape(runs[r]?.key ?? '')}"]`)
      if (runEl) return runEl.querySelector<HTMLElement>(`[data-sentence="${index}"]`)
    }
  }
  return root.querySelector<HTMLElement>(`[data-sentence="${index}"]`)
}

/** 正文里的一张图 */
export const pictureOf = (root: ParentNode, block: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-block="${CSS.escape(block)}"]`)

export const allSentences = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-sentence]')]

/** 只收集指定块范围内的句子，避免对整章数千句做线性扫描 */
export function sentencesInRuns(root: ParentNode, runs: readonly Run[], from: number, to: number): HTMLElement[] {
  const out: HTMLElement[] = []
  const article = root.querySelector('article') ?? root
  for (let i = Math.max(0, from); i < Math.min(runs.length, to); i++) {
    const key = runs[i]?.key
    if (!key) continue
    const el = article.querySelector(`[data-run="${CSS.escape(key)}"]`)
    if (!el) continue
    for (const s of el.querySelectorAll<HTMLElement>('[data-sentence]')) out.push(s)
  }
  return out
}

/** 画面上的一句是全书的第几句 */
export const indexIn = (el: HTMLElement | undefined): number => (el ? Number(el.dataset.sentence) : -1)
export const wordOf = (root: ParentNode, index: number, word: number | null | undefined, runs?: readonly Run[]): HTMLElement | null => (word === null || word === undefined ? null : (sentenceOf(root, index, runs)?.querySelector<HTMLElement>(`[data-word="${word}"]`) ?? null))
export const firstRect = (el: Element | null | undefined): DOMRect | undefined => el?.getClientRects()[0]
export const lastRect = (el: Element | null | undefined): DOMRect | undefined => {
  const all = el?.getClientRects()
  return all?.[all.length - 1]
}
/** 一句里的字，不算注音。偏移都是从这一句的开头数的第几个字 */
function textsOf(el: Element): Text[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('rt, rp') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
  const out: Text[] = []
  while (walker.nextNode()) out.push(walker.currentNode as Text)
  return out
}
/** 一句的第几个字在哪里 */
export function charRect(el: Element, offset: number): DOMRect | undefined {
  let left = offset
  for (const node of textsOf(el)) {
    if (left >= node.length) {
      left -= node.length
      continue
    }
    const range = document.createRange()
    range.setStart(node, left)
    range.setEnd(node, left + 1)
    return range.getClientRects()[0] ?? undefined
  }
  return undefined
}
/** 一句里第一个满足条件的字。字是按读的顺序排的，所以折半找，很长的一句也只量十几次 */
export function firstChar(el: Element, ok: (rect: DOMRect) => boolean): number {
  let [low, high] = [0, textsOf(el).reduce((n, t) => n + t.length, 0)]
  while (low < high) {
    const mid = (low + high) >> 1
    const rect = charRect(el, mid)
    if (rect && ok(rect)) high = mid
    else low = mid + 1
  }
  return low
}
/** 自己点开的一段要看得见：一屏放得下就整个露出来，放不下就把标题放到最上面 */
export function reveal(section: HTMLElement): void {
  const box = section.closest<HTMLElement>('[data-study]')
  if (!box) return
  const [area, own] = [box.getBoundingClientRect(), section.getBoundingClientRect()]
  if (own.bottom > area.bottom) box.scrollTop += Math.min(own.bottom - area.bottom, own.top - area.top)
}
