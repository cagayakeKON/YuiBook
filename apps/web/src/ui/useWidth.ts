import { useCallback, useState } from 'react'

const remembered = new Map<string, number>()

/** 量一个元素有多宽，变了就重画。传入 key 时记住上次宽度，避免返回页面时同步读 clientWidth 触发整页重排。 */
export function useWidth(key?: string): [(el: HTMLElement | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(() => (key ? (remembered.get(key) ?? 0) : 0))
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return undefined
      const update = (next: number) => {
        const rounded = Math.round(next)
        if (key && rounded > 0) remembered.set(key, rounded)
        setWidth((old) => (old === rounded ? old : rounded))
      }
      // 没有记录时，第一帧以前就要量好：等 ResizeObserver 的话会先画出一帧只有一栏的大封面，再跳成几栏。
      // 有记录的（从书里回到书架）不量，免得打断过场
      if ((!key || !remembered.has(key)) && el.clientWidth) update(el.clientWidth)
      if (typeof ResizeObserver !== 'function') return undefined
      let frame = 0
      const seen = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => update(w ?? el.clientWidth))
      })
      seen.observe(el)
      return () => {
        cancelAnimationFrame(frame)
        seen.disconnect()
      }
    },
    [key],
  )
  return [ref, width]
}
