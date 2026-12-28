import { type PointerEvent, useCallback, useRef } from 'react'
import { motion } from '../theme/index.ts'

/** 拉下去这么多就关 */
const FAR = 72
/** 拉得不远但很快（每毫秒的像素），也关 */
const FLICK = 0.45
const LEAST = 32
/** 松手时该不该关上。距离和速度各算各的，慢慢拉一点点不关 */
export const sheetLetGo = (distance: number, time: number): boolean => distance > FAR || (distance > LEAST && distance / Math.max(1, time) > FLICK)

const offsetOf = (el: HTMLElement) => Number.parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0') || 0
/** 按在这些上面是要点它、填它，不是要拉面板 */
const BUSY = 'button,a,input,textarea,label,[role=slider],[contenteditable]'
/** 从按下的地方到面板之间，有没有哪一块已经滚下去了。滚下去了，往下拉是要滚回去 */
function scrolled(from: Element, panel: HTMLElement) {
  for (let at: Element | null = from; at && at !== panel; at = at.parentElement) if (at.scrollTop > 0) return true
  return panel.scrollTop > 0
}
/**
 * 手机底部面板的拖柄（handle），或者整张面板（sheet）：整张面板跟着手指走，松手时够远或够快就从手指停的地方接着滑下去，不够就弹回去。
 * 直接写在面板上，不经过 React，拖的时候面板里的列表不会重画。translate 和进退场用的 transform 是两样，不会互相盖掉。
 */
export function useSheetDrag(close: () => void, area: 'handle' | 'sheet' = 'handle') {
  const held = useRef<{ id: number; x: number; y: number; time: number; from: number; panel: HTMLElement } | null>(null)
  // 正文要保留原生滚动。仅在顶端起手向下拉时接管，避免浏览器取消指针事件。
  const scrollRef = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const move = (e: TouchEvent) => {
      const d = held.current
      const touch = e.touches[0]
      if (d && touch && e.touches.length === 1 && e.cancelable && touch.clientY - d.y > Math.abs(touch.clientX - d.x)) e.preventDefault()
    }
    el.addEventListener('touchmove', move, { passive: false })
    return () => el.removeEventListener('touchmove', move)
  }, [])
  const end = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const d = held.current
    if (!d || d.id !== e.pointerId) return
    held.current = null
    const moved = Math.max(0, d.from + e.clientY - d.y)
    if (!cancelled && sheetLetGo(moved, e.timeStamp - d.time)) return close()
    d.panel.style.translate = ''
    if (moved && !matchMedia('(prefers-reduced-motion: reduce)').matches) d.panel.animate([{ translate: `0 ${moved}px` }, { translate: '0 0' }], { duration: 220, easing: motion.ease })
  }
  return {
    ref: area === 'sheet' ? scrollRef : undefined,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const target = e.target as Element
      const panel = e.currentTarget.closest<HTMLElement>('[role=dialog]')
      // 从面板里再打开的一层画在别处，事件却会传到这里来，不能跟着动
      if (!e.isPrimary || e.button !== 0 || !panel || !e.currentTarget.contains(target) || target.closest(BUSY)) return
      if (area === 'sheet' && scrolled(target, panel)) return
      // 还在弹回去时又按住：从现在的地方接着走
      const from = offsetOf(panel)
      for (const a of panel.getAnimations()) if (!('animationName' in a) && !('transitionProperty' in a)) a.cancel()
      panel.style.translate = `0 ${from}px`
      held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, from, panel }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = held.current
      if (d?.id === e.pointerId) d.panel.style.translate = `0 ${Math.max(0, d.from + e.clientY - d.y)}px`
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => end(e, false),
    onPointerCancel: (e: PointerEvent<HTMLElement>) => end(e, true),
  }
}
