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
/** 自己点开的一段要看得见：一屏放得下就整个露出来，放不下就把标题放到最上面 */
export function reveal(section: HTMLElement): void {
  const box = section.closest<HTMLElement>('[data-study]')
  if (!box) return
  const [area, own] = [box.getBoundingClientRect(), section.getBoundingClientRect()]
  if (own.bottom > area.bottom) box.scrollTop += Math.min(own.bottom - area.bottom, own.top - area.top)
}
