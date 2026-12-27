import { Component, type ReactNode, type RefObject, useEffect } from 'react'
import { focusOf, type HeldRow, look, putBack, remember } from './place.ts'

interface KeepPlaceProps {
  /** 怎么排的：几栏、多密、旁边有没有开着详情、是不是在选多条。变了就要放回去 */
  layout: string
  /** 正在看的那一条 */
  anchor: string | null
  scroller: RefObject<HTMLElement | null>
  /** 排好以后把焦点还给那一条 */
  refocus: RefObject<boolean>
  children: ReactNode
}
interface Before {
  rows: HeldRow[]
  /** 本来就在最上面 */
  top: boolean
}
/** 本来在最上面的，那一条只动了这么一点，就还停在最上面，不把第一行切掉半截 */
const NEAR = 56
/**
 * 列表换了排法时，眼前的那一条留在原来的高度。那一条已经删掉了，就用旁边的。
 * 要在画面改掉以前量一次，只有类组件的 getSnapshotBeforeUpdate 赶得上。
 */
export class KeepPlace extends Component<KeepPlaceProps> {
  override getSnapshotBeforeUpdate(before: KeepPlaceProps): Before | null {
    const el = this.props.scroller.current
    return before.layout === this.props.layout ? null : { rows: look(el, this.props.anchor ?? before.anchor), top: !!el && el.scrollTop <= 1 }
  }
  override componentDidUpdate(before: KeepPlaceProps, _state: unknown, was: Before | null): void {
    if (!was) return
    const { scroller, refocus, anchor } = this.props
    // 在详情里取消了收藏，焦点跟着那一栏没有了
    if (before.anchor && !anchor && document.activeElement === document.body) refocus.current = true
    const row = putBack(scroller.current, was.rows, was.top ? NEAR : 0)
    if (refocus.current && row) {
      const focus = () => focusOf(row.id, scroller.current)?.focus({ preventScroll: true })
      if (focusOf(row.id, scroller.current)) focus()
      else requestAnimationFrame(focus)
    }
    refocus.current = false
  }
  override render(): ReactNode {
    return this.props.children
  }
}

/** 转过屏幕、拉窗口时没有重新画，另外看着：停下来时记住眼前有哪几条，宽度变了就放回去 */
export function useKeepOnResize(scroller: RefObject<HTMLElement | null>, anchor: string | null, on: boolean): void {
  useEffect(() => {
    const el = scroller.current
    if (!el || !on) return
    remember(el, anchor)
    let width = el.clientWidth
    let timer = 0
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => remember(el, anchor), 160)
    }
    const sizes = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      putBack(el, look(el, anchor))
    })
    sizes.observe(el)
    el.addEventListener('scroll', later, { passive: true })
    return () => {
      clearTimeout(timer)
      sizes.disconnect()
      el.removeEventListener('scroll', later)
    }
  }, [scroller, anchor, on])
}
