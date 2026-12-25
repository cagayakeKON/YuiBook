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
/**
 * 把词表里选中的那一格露出来。词表先画一遍，量好了才分成两栏，所以等它排好再看要不要滚：
 * 微任务排在那之后，又在画到屏幕上之前。还没排好就滚，会白白滚走一截，把译文切掉半行。
 */
export function showPicked(box: Element): () => void {
  let live = true
  queueMicrotask(() => live && box.querySelector('[data-vocabulary] [data-on]')?.scrollIntoView({ block: 'nearest' }))
  return () => {
    live = false
  }
}
