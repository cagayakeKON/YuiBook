import { type PointerEvent, useRef } from 'react'
import { motion } from '../theme/index.ts'

/** 拉下去这么多就关 */
const FAR = 72
/** 拉得不远但很快（每毫秒的像素），也关 */
const FLICK = 0.45
const LEAST = 32
/** 松手时该不该关上。距离和速度各算各的，慢慢拉一点点不关 */
export const sheetLetGo = (distance: number, time: number): boolean => distance > FAR || (distance > LEAST && distance / Math.max(1, time) > FLICK)

const offsetOf = (el: HTMLElement) => Number.parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0') || 0
/**
 * 手机底部面板顶上的拖柄：整张面板跟着手指走，松手时够远或够快就从手指停的地方接着滑下去，不够就弹回去。
 * 直接写在面板上，不经过 React，拖的时候面板里的列表不会重画。translate 和进退场用的 transform 是两样，不会互相盖掉。
 */
export function useSheetDrag(close: () => void) {
  const held = useRef<{ id: number; y: number; time: number; from: number; panel: HTMLElement } | null>(null)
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
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const panel = e.currentTarget.closest<HTMLElement>('[role=dialog]')
      if (!e.isPrimary || e.button !== 0 || !panel || (e.target as Element).closest('button')) return
      // 还在弹回去时又按住：从现在的地方接着走
      const from = offsetOf(panel)
      for (const a of panel.getAnimations()) if (!('animationName' in a) && !('transitionProperty' in a)) a.cancel()
      panel.style.translate = `0 ${from}px`
      held.current = { id: e.pointerId, y: e.clientY, time: e.timeStamp, from, panel }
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
