import { useLayoutEffect, useRef } from 'react'

/** 词表里的一格，和格子里的第几个按钮 */
interface Spot {
  at: string | undefined
  id: string | undefined
  button: number
}
const cells = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('[data-vocabulary] li')]
const buttonsIn = (cell: HTMLElement) => [...cell.querySelectorAll('button')]

/**
 * 转屏幕时，右边一栏和上下分开的一块互相换，里面的东西全是新的。
 * 键盘焦点原来在词表的哪个按钮上，换过去还在同一个词的同一个按钮上。选中的那一格也露出来。
 */
export function useKeepFocus(side: boolean): void {
  const last = useRef<Spot | null>(null)
  useLayoutEffect(() => {
    const follow = ({ target }: FocusEvent) => {
      const button = target instanceof Element ? target.closest('button') : null
      const cell = button?.closest<HTMLElement>('[data-vocabulary] li')
      last.current = cell && button ? { at: cell.dataset.at, id: cell.dataset.id, button: buttonsIn(cell).indexOf(button) } : null
    }
    // 点了空白处，焦点是自己放开的，换过去也不再给它
    const leave = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('[data-vocabulary]'))) last.current = null
    }
    document.addEventListener('focusin', follow)
    document.addEventListener('pointerdown', leave)
    return () => {
      document.removeEventListener('focusin', follow)
      document.removeEventListener('pointerdown', leave)
    }
  }, [])
  const before = useRef(side)
  useLayoutEffect(() => {
    if (before.current === side) return
    before.current = side
    const spot = last.current
    // 换下来的那一块可能还在淡出，只找新的
    const panel = document.querySelector(side ? '[data-reader-aside]' : '[data-analysis-sheet], [data-card]')
    if (!panel) return
    const cell = spot && cells(panel).find((c) => c.dataset.at === spot.at && c.dataset.id === spot.id)
    if (cell) buttonsIn(cell)[spot.button]?.focus({ preventScroll: true })
    // 手机上的词表先画一遍，量好了才分成两栏。微任务排在那之后，又在画到屏幕上之前
    queueMicrotask(() => panel.querySelector('[data-study] [data-on]')?.scrollIntoView({ block: 'nearest' }))
  }, [side])
}
