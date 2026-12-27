import { styled } from '@mui/material/styles'
import { type CSSProperties, createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'

const Hold = styled('div')({ display: 'contents' })
const Going = createContext(false)
/** 画到别处去的（createPortal），外面的 [data-leaving] 选不到，用这个问自己是不是正在退场 */
export const useIsLeaving = () => useContext(Going)
/**
 * 关掉以后再留一小会儿，让里面的东西退场。children 是空的就是关了。
 * 退场的样子由里面的部件自己定，写在 [data-leaving] > & 里
 */
export function Leaving({ children, time = 140, style }: { children: ReactNode; time?: number; style?: CSSProperties | undefined }) {
  const open = !!children
  const last = useRef<{ children: ReactNode; style: CSSProperties | undefined }>({ children, style })
  if (open) last.current = { children, style }
  const [shown, setShown] = useState(open)
  const [leaving, setLeaving] = useState(false)
  if (shown !== open) {
    setShown(open)
    setLeaving(!open && !matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
  useEffect(() => {
    if (!leaving) return
    const id = setTimeout(() => setLeaving(false), time)
    return () => clearTimeout(id)
  }, [leaving, time])
  if (!open && !leaving) return null
  return (
    <Hold data-leaving={leaving ? '' : undefined} inert={leaving} style={last.current.style}>
      <Going value={leaving}>{last.current.children}</Going>
    </Hold>
  )
}
