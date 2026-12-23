import { type RefObject, useEffect } from 'react'
import { useReader } from './store.ts'

/** 从菜单里选了“写笔记”，光标直接放进去 */
export function useNoteFocus(input: RefObject<HTMLTextAreaElement | null>, then?: () => void): void {
  const noting = useReader((s) => s.noting)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在要写的那一次放
  useEffect(() => {
    if (!noting || !input.current) return
    input.current.scrollIntoView({ block: 'nearest' })
    input.current.focus({ preventScroll: true })
    then?.()
  }, [noting])
}
