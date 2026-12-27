import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FavoriteView } from '../../data/index.ts'
import { bindWindow, type HeldRow } from './place.ts'
import { RowHeights } from './rowHeights.ts'

interface Props {
  list: FavoriteView[]
  rows: number[][]
  estimate: number
  children(indices: number[], i: number): ReactNode
}

/** 每个分类独立测量。滚动容器仍由 FavoritesPage 管理，只有屏幕附近的完整视觉行挂在树上。 */
export function Windowed({ list, rows, estimate, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  // 保存笔记、播放或同步会产生新的视图对象。仅凭对象身份重置行高会把累计误差带回列表。
  const [measured] = useState(() => new Map<string, { height: number; partner: string | undefined; estimate: number }>())
  const layout = useMemo(() => {
    const positions = new Map<string, number>()
    const heights = new RowHeights(
      rows.map((indices, i) => {
        for (const n of indices) {
          const v = list[n]
          if (v) positions.set(v.id, i)
        }
        const entry = list[indices[0] ?? -1]
        const known = entry && measured.get(entry.id)
        return known?.estimate === estimate && known.partner === list[indices[1] ?? -1]?.id ? known.height : estimate
      }),
    )
    return { heights, positions }
  }, [list, rows, estimate, measured])
  const { heights, positions } = layout
  const atEnd = useRef(false)
  const [range, setWindow] = useState(() => heights.range(0, 800))
  const first = Math.max(0, Math.min(range.first, rows.length - 1))
  const end = Math.min(rows.length, range.end)
  useLayoutEffect(() => {
    const el = root.current
    const scroll = el?.closest<HTMLElement>('[data-scroller]')
    if (!el || !scroll) return
    const update = (force = false) => {
      const next = heights.range(scroll.scrollTop, scroll.clientHeight)
      setWindow((current) => (!force && next.first === current.first && next.end === current.end ? current : next))
    }
    // 换入新行后 scrollHeight 可能先长高。用换入前的位置判断手指是否已到末尾。
    const onScroll = () => {
      atEnd.current = scroll.scrollTop > 0 && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 1
      update()
    }
    const seek = (held: HeldRow) => {
      const index = positions.get(held.id)
      if (index === undefined) return false
      scroll.scrollTop = Math.max(0, heights.top(index) - held.top)
      update(true)
      return true
    }
    const release = bindWindow(scroll, seek)
    atEnd.current = false
    const resize = new ResizeObserver(() => {
      update()
    })
    resize.observe(scroll)
    scroll.addEventListener('scroll', onScroll, { passive: true })
    update(true)
    return () => {
      release()
      resize.disconnect()
      scroll.removeEventListener('scroll', onScroll)
    }
  }, [heights, positions])
  // 动态字体、列宽与朗读按钮会改变实际行高。屏幕上方的差额加回滚动量，不推移正在读的行。
  useLayoutEffect(() => {
    const el = root.current
    const scroll = el?.closest<HTMLElement>('[data-scroller]')
    if (!el || !scroll) return
    const measure = (items: Element[]) => {
      const top = scroll.scrollTop
      const anchor = heights.at(top)
      const bottom = end === rows.length && (atEnd.current || (top > 0 && scroll.scrollHeight - scroll.clientHeight - top <= 1))
      let moved = 0
      let changed = false
      for (const item of items) {
        const index = Number(item.getAttribute('data-visual-row'))
        const height = item.getBoundingClientRect().height
        const row = rows[index]
        const entry = list[row?.[0] ?? -1]
        if (entry && height > 0) measured.set(entry.id, { height, partner: list[row?.[1] ?? -1]?.id, estimate })
        const delta = heights.measure(index, height)
        if (delta) changed = true
        if (index < anchor) moved += delta
      }
      if (!changed) return
      el.style.paddingTop = `${heights.top(first)}px`
      el.style.paddingBottom = `${Math.max(0, heights.top(rows.length) - heights.top(end))}px`
      if (bottom) scroll.scrollTop = scroll.scrollHeight
      else if (moved) scroll.scrollTop = top + moved
      setWindow(heights.range(scroll.scrollTop, scroll.clientHeight))
    }
    const observer = new ResizeObserver((entries) => measure(entries.map((e) => e.target)))
    const items = Array.from(el.children)
    measure(items)
    for (const item of items) observer.observe(item)
    return () => observer.disconnect()
  }, [first, end, heights, rows, list, estimate, measured])
  return (
    <div ref={root} data-windowed="" style={{ paddingTop: heights.top(first), paddingBottom: heights.top(rows.length) - heights.top(end) }}>
      {rows.slice(first, end).map((indices, i) => (
        <div key={list[indices[0] ?? -1]?.id} data-visual-row={first + i} style={{ display: 'flow-root' }}>
          {children(indices, first + i)}
        </div>
      ))}
    </div>
  )
}
