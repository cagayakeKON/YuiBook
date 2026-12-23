import { useEffect, useState } from 'react'

const size = () => ({ width: innerWidth, height: innerHeight })
/** 窗口大小。手机上弹出键盘、收起地址栏时不算变，免得正在看的字跳走 */
export function useViewport(): { width: number; height: number } {
  const [view, setView] = useState(size)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (document.activeElement?.matches('textarea, input')) return
        setView((old) => {
          const next = size()
          const dh = Math.abs(next.height - old.height)
          return next.width === old.width && (!dh || (next.width < 900 && dh < 120)) ? old : next
        })
      }, 120)
    }
    addEventListener('resize', changed)
    return () => {
      clearTimeout(timer)
      removeEventListener('resize', changed)
    }
  }, [])
  return view
}
/** 书的字体是用到哪些字就取哪些，取来以后行长会变，要重新量 */
export function useFontsVersion(): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    const done = () => setN((x) => x + 1)
    document.fonts.addEventListener('loadingdone', done)
    return () => document.fonts.removeEventListener('loadingdone', done)
  }, [])
  return n
}
