import { useLayoutEffect, useRef } from 'react'
import { motion } from '../theme/index.ts'

const AWAY = 28
/**
 * 往里走一层，新的一页从右边来（in）；退回去，从左边来（out）。先变实，再停稳，底色不动。
 * 第一帧就看得见内容，不从全空开始，免得白闪一下。
 * 一直连着点时，从头放新的那一次，不等前面的放完
 */
export function turnPage(parts: (Element | null | undefined)[], way: 'in' | 'out') {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const el of parts) {
    if (!el) continue
    for (const a of el.getAnimations()) if (a.id === 'turn') a.cancel()
    el.animate(
      [
        { opacity: 0.4, transform: `translateX(${way === 'in' ? AWAY : -AWAY}px)` },
        { opacity: 1, offset: 0.5 },
        { opacity: 1, transform: 'none' },
      ],
      { id: 'turn', duration: 260, easing: motion.ease },
    )
  }
}
/** 一层一层往里走的画面。key 换了就动一次，depth 决定往哪边 */
export function useTurnPage(key: string, depth: number, parts: () => (Element | null | undefined)[]) {
  const last = useRef({ key, depth })
  const find = useRef(parts)
  find.current = parts
  useLayoutEffect(() => {
    const before = last.current
    last.current = { key, depth }
    if (before.key !== key) turnPage(find.current(), depth >= before.depth ? 'in' : 'out')
  }, [key, depth])
}
