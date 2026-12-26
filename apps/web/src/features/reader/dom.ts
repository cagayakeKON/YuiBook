/** 正文是普通的文字，位置要直接从页面上量 */
export const sentenceOf = (root: ParentNode, index: number): HTMLElement | null => root.querySelector(`[data-sentence="${index}"]`)
export const allSentences = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-sentence]')]
/** 画面上的一句是全书的第几句 */
export const indexIn = (el: HTMLElement | undefined): number => (el ? Number(el.dataset.sentence) : -1)
export const wordOf = (root: ParentNode, index: number, word: number | null | undefined): HTMLElement | null => (word === null || word === undefined ? null : (sentenceOf(root, index)?.querySelector(`[data-word="${word}"]`) ?? null))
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
