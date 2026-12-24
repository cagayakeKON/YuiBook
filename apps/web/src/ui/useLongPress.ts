import type { CSSObject } from '@mui/material/styles'
import { type MouseEvent, type PointerEvent, type TouchEvent, useEffect, useRef } from 'react'

/** 按住这么久算长按 */
const LONG = 500
/** 手指挪开这么远就不算了，是在滚动 */
const MOVED = 10
export interface Point {
  x: number
  y: number
}
/** 能长按的东西：不要弹出系统自己的菜单，也不要选中旁边的字 */
export const holdable: CSSObject = { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none', touchAction: 'manipulation' }

/**
 * 右键和长按打开同一个菜单。用法是 {...hold((place) => 打开菜单)}，一排里的每一个都可以用同一个 hold。
 * iPad 的 Safari 长按时不会说是右键，所以自己计时。
 */
export function useLongPress() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const from = useRef<Point | null>(null)
  /** 这一次已经打开了菜单，松手时不能再算点了一下 */
  const held = useRef(false)
  const stop = () => {
    clearTimeout(timer.current)
    from.current = null
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  return (open: (place: Point) => void) => ({
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      // 安卓的浏览器长按时自己会说是右键，这时不用再等
      const touching = from.current !== null
      stop()
      if (held.current) return
      held.current = touching
      open({ x: e.clientX, y: e.clientY })
    },
    onPointerDown: (e: PointerEvent) => {
      stop()
      held.current = false
      if (e.pointerType === 'mouse') return
      const place = { x: e.clientX, y: e.clientY }
      from.current = place
      timer.current = setTimeout(() => {
        held.current = true
        open(place)
      }, LONG)
    },
    onPointerMove: (e: PointerEvent) => {
      if (from.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > MOVED) stop()
    },
    onPointerUp: stop,
    onPointerCancel: () => {
      stop()
      held.current = false
    },
    onPointerLeave: stop,
    // 菜单打开时手指还按着，松手的那一下不能点到菜单外面，把它又关掉
    onTouchEnd: (e: TouchEvent) => {
      if (!held.current || !e.cancelable) return
      e.preventDefault()
      held.current = false
    },
    onClickCapture: (e: MouseEvent) => {
      if (!held.current) return
      held.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  })
}
