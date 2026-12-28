import type { CSSObject } from '@mui/material/styles'
import { type MouseEvent, type PointerEvent, type TouchEvent, useEffect, useRef } from 'react'

/** 按住这么久算长按 */
const LONG = 500
/** 手指挪开这么远就不算了，是在滚动 */
const MOVED = 10

// 松手时菜单已盖住原卡片，Safari 补发的点击可能直接落在遮罩上。
// 只拦这次松手附近的点击。下一次真实按下（包括鼠标）立即解除。
function guardRelease({ clientX, clientY }: PointerEvent) {
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  const clear = () => {
    clearTimeout(timeout)
    controller.abort()
  }
  const timeout = setTimeout(clear, 500)
  document.addEventListener('pointerdown', clear, options)
  document.addEventListener(
    'click',
    (event) => {
      if (!event.detail || Math.hypot(event.clientX - clientX, event.clientY - clientY) > MOVED) return
      clear()
      event.preventDefault()
      event.stopPropagation()
    },
    options,
  )
}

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
  // 收藏卡片内还有朗读按钮。只让最近的长按入口响应，保留外层滑动手势。
  const owns = (e: MouseEvent) => e.target instanceof Element && e.target.closest('[data-long-press]') === e.currentTarget
  return (open: (place: Point) => void) => ({
    'data-long-press': '',
    onContextMenu: (e: MouseEvent) => {
      if (!owns(e)) return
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
      if (e.pointerType === 'mouse' || !owns(e)) return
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
    onPointerUp: (e: PointerEvent) => {
      stop()
      if (held.current && e.pointerType !== 'mouse') guardRelease(e)
    },
    onPointerCancel: () => {
      stop()
      held.current = false
    },
    onPointerLeave: stop,
    // 菜单打开时手指还按着，松手的那一下不能点到菜单外面，把它又关掉
    onTouchEnd: (e: TouchEvent) => {
      if (held.current && e.cancelable) e.preventDefault()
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
