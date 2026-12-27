import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { FavoriteFilter } from '../../data/index.ts'
import { prefersReducedMotion } from '../../platform/index.ts'

export const PAGER_KINDS: readonly FavoriteFilter['kind'][] = ['all', 'word', 'sentence', 'grammar']
const EDGE_GUARD = 28
const LOCK_X = 11
const LOCK_RATIO = 1.5
const FLICK_MIN_X = 38
const FLICK_VELOCITY = 0.55 // px/ms
const RUBBER_DAMP = 0.28

export interface PagerState<Key extends string = FavoriteFilter['kind']> {
  /** 当前拖拽或动画的水平位移（CSS px） */
  offsetPx: number
  /** 相对一页宽度的进度：(-1, 1)，左滑向下一类为正，右滑向上一类为负 */
  progress: number
  /** 当前正在露出的相邻分类（按需挂载，静止时为 null） */
  neighbor: Key | null
  /** 相邻分类位于右侧（1）还是左侧（-1） */
  neighborSide: -1 | 1
  /** 当前过渡时长（ms），拖拽中或减少动画时为 0 */
  durationMs: number
  /** 是否正在横向拖拽 */
  dragging: boolean
}

export function slowThreshold(width: number): number {
  return Math.max(44, Math.min(94, width * 0.25))
}

export function shouldCommitSwipe(dx: number, velocityPxPerMs: number, width: number): boolean {
  const absX = Math.abs(dx)
  if (absX >= slowThreshold(width)) {
    // 若末段明显反向拖回，则不提交
    if (velocityPxPerMs !== 0 && Math.sign(velocityPxPerMs) !== Math.sign(dx) && Math.abs(velocityPxPerMs) > 0.35) {
      return false
    }
    return true
  }
  return absX >= FLICK_MIN_X && Math.sign(velocityPxPerMs) === Math.sign(dx) && Math.abs(velocityPxPerMs) > FLICK_VELOCITY
}

export function settleDurationMs(remainingPx: number, width: number, velocityPxPerMs: number): number {
  if (width <= 0) return 235
  const ratio = Math.min(1, Math.max(0, Math.abs(remainingPx) / width))
  const speedBoost = Math.min(0.45, Math.abs(velocityPxPerMs) * 0.25)
  const raw = Math.round((140 + ratio * 195) * (1 - speedBoost))
  return Math.max(140, Math.min(335, raw))
}

const IDLE = { offsetPx: 0, progress: 0, neighbor: null, neighborSide: 1, durationMs: 0, dragging: false } as const

export function usePager<Key extends string>({ enabled, kind, container, onCommit, pages }: { enabled: boolean; kind: Key; container: RefObject<HTMLElement | null>; onCommit(next: Key): void; pages: readonly Key[] }) {
  const [state, setState] = useState<PagerState<Key>>(IDLE)
  const timer = useRef<number | null>(null)
  const pendingCommit = useRef<Key | null>(null)
  const frame = useRef(0)
  const drag = useRef<{
    id: number
    startX: number
    startY: number
    lastX: number
    lastT: number
    vx: number
    locked: 'none' | 'x' | 'y'
    width: number
  } | null>(null)

  const clearTimer = useCallback(() => {
    cancelAnimationFrame(frame.current)
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  const reset = useCallback(() => {
    clearTimer()
    pendingCommit.current = null
    drag.current = null
    setState(IDLE)
  }, [clearTimer])

  // 失焦、旋转或禁用时清除残余变换
  useEffect(() => {
    if (!enabled) reset()
  }, [enabled, reset])

  useEffect(() => {
    const onAbort = () => reset()
    window.addEventListener('resize', onAbort)
    window.addEventListener('blur', onAbort)
    return () => {
      clearTimer()
      window.removeEventListener('resize', onAbort)
      window.removeEventListener('blur', onAbort)
    }
  }, [clearTimer, reset])

  /** 点击分类标签时的平滑分页过渡 */
  const goToKind = useCallback(
    (next: Key) => {
      if (next === kind) return
      clearTimer()
      pendingCommit.current = null
      drag.current = null
      if (!enabled || prefersReducedMotion()) {
        setState(IDLE)
        onCommit(next)
        return
      }
      const curIdx = pages.indexOf(kind)
      const nextIdx = pages.indexOf(next)
      const width = container.current?.clientWidth || window.innerWidth || 390
      if (curIdx < 0 || nextIdx < 0 || width <= 0) {
        onCommit(next)
        return
      }
      const side: -1 | 1 = nextIdx > curIdx ? 1 : -1
      pendingCommit.current = next
      // 先在 0 位挂载目标页，下一帧平滑滑入
      setState({ offsetPx: 0, progress: 0, neighbor: next, neighborSide: side, durationMs: 0, dragging: false })
      frame.current = requestAnimationFrame(() => {
        setState({ offsetPx: -side * width, progress: side, neighbor: next, neighborSide: side, durationMs: 290, dragging: false })
        timer.current = window.setTimeout(() => {
          const target = pendingCommit.current
          pendingCommit.current = null
          timer.current = null
          setState(IDLE)
          if (target) onCommit(target)
        }, 295)
      })
    },
    [enabled, kind, container, onCommit, clearTimer, pages],
  )

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || window.getSelection()?.isCollapsed === false || container.current?.querySelector('textarea:focus')) return
      // 多指触控时取消已有拖动，避免干扰缩放
      if (drag.current !== null) {
        reset()
        return
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return
      if (document.querySelector('[role=dialog],[role=alertdialog],[role=menu]')) return
      if (window.visualViewport && window.visualViewport.scale > 1.02) return
      const target = e.target as Element | null
      if (target?.closest('button, a, input, textarea, [role=button]')) return
      const vw = window.innerWidth
      if (e.clientX < EDGE_GUARD || e.clientX > vw - EDGE_GUARD) return

      clearTimer()
      if (pendingCommit.current) {
        const committed = pendingCommit.current
        pendingCommit.current = null
        onCommit(committed)
      }
      const width = container.current?.clientWidth || vw || 390
      drag.current = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastT: performance.now(),
        vx: 0,
        locked: 'none',
        width,
      }
    },
    [enabled, container, clearTimer, onCommit, reset],
  )

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      if (window.getSelection()?.isCollapsed === false || (window.visualViewport && window.visualViewport.scale > 1.02)) {
        reset()
        return
      }
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      if (d.locked === 'none') {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          d.locked = 'y'
          return
        }
        if (Math.abs(dx) >= LOCK_X && Math.abs(dx) > Math.abs(dy) * LOCK_RATIO) {
          d.locked = 'x'
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // ignore unsupported capture
          }
        } else {
          return
        }
      }
      if (d.locked !== 'x') return

      const now = performance.now()
      const dt = Math.max(1, now - d.lastT)
      const instantV = (e.clientX - d.lastX) / dt
      d.vx = d.vx * 0.4 + instantV * 0.6
      d.lastX = e.clientX
      d.lastT = now

      const curIdx = pages.indexOf(kind)
      const side: -1 | 1 = dx < 0 ? 1 : -1
      const neighbor = pages[curIdx + side] ?? null
      const offsetPx = neighbor ? Math.max(-d.width, Math.min(d.width, dx)) : dx * RUBBER_DAMP
      const progress = neighbor ? -offsetPx / d.width : 0
      setState({ offsetPx, progress, neighbor, neighborSide: side, durationMs: 0, dragging: true })
    },
    [kind, reset, pages],
  )

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      drag.current = null
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      if (d.locked !== 'x') return

      const dx = e.clientX - d.startX
      const curIdx = pages.indexOf(kind)
      const side: -1 | 1 = dx < 0 ? 1 : -1
      const neighbor = pages[curIdx + side] ?? null
      const reduced = prefersReducedMotion()

      if (!cancelled && neighbor && shouldCommitSwipe(dx, d.vx, d.width)) {
        if (reduced) {
          setState(IDLE)
          onCommit(neighbor)
          return
        }
        const remaining = d.width - Math.abs(dx)
        const duration = settleDurationMs(remaining, d.width, d.vx)
        pendingCommit.current = neighbor
        setState({ offsetPx: -side * d.width, progress: side, neighbor, neighborSide: side, durationMs: duration, dragging: false })
        timer.current = window.setTimeout(() => {
          const target = pendingCommit.current
          pendingCommit.current = null
          timer.current = null
          setState(IDLE)
          if (target) onCommit(target)
        }, duration + 16)
      } else {
        if (reduced) {
          setState(IDLE)
          return
        }
        const duration = 235
        setState((s) => ({ ...s, offsetPx: 0, progress: 0, durationMs: duration, dragging: false }))
        timer.current = window.setTimeout(() => {
          timer.current = null
          setState(IDLE)
        }, duration + 16)
      }
    },
    [kind, onCommit, pages],
  )

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false), [finishDrag])
  const onPointerCancel = useCallback((e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true), [finishDrag])

  return {
    state,
    goToKind,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  }
}
