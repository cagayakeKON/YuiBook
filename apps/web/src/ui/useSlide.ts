import { type RefObject, useLayoutEffect, useRef } from 'react'
import { motion } from '../theme/index.ts'

/**
 * 几个里选一个时，选中的那块底从原来的一段滑到新的一段。底画在按钮的 ::before 里，动的只有它，字不动。
 * 连着换时从现在的位置接着走。
 */
export function useSlide(group: RefObject<HTMLElement | null>, value: unknown) {
  const last = useRef<HTMLElement | null>(null)
  const running = useRef<Animation | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了选中的才动
  useLayoutEffect(() => {
    const next = group.current?.querySelector<HTMLElement>('[aria-pressed=true]') ?? null
    const from = last.current
    last.current = next
    if (!from || !next || from === next || !from.isConnected || !next.offsetWidth || !from.offsetWidth || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // 折成两行时不滑，斜着飞过去会盖住别的字
    if (from.offsetTop !== next.offsetTop) return
    let left = from.offsetLeft
    let width = from.offsetWidth
    const now = running.current
    if (now?.playState === 'running') {
      const style = getComputedStyle(from, '::before')
      const at = new DOMMatrixReadOnly(style.transform)
      left += at.e
      width *= at.a
    }
    running.current?.cancel()
    running.current = next.animate([{ transform: `translateX(${left - next.offsetLeft}px) scaleX(${width / next.offsetWidth})` }, { transform: 'none' }], { duration: 240, easing: motion.ease, pseudoElement: '::before' })
  }, [value])
}
