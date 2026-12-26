import { useEffect, useState } from 'react'

const size = () => ({ width: innerWidth, height: innerHeight })
/** 软键盘遮掉的高度。正文仍按打开键盘前的版心排，输入中的控件在可视区域里避让。 */
export function useKeyboardInset(height: number): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const screen = window.visualViewport
    const measure = () => {
      const covered = height - (screen ? screen.height + screen.offsetTop : innerHeight)
      setInset(document.activeElement?.matches('input,textarea') && covered > 100 && (!screen || screen.scale === 1) ? Math.round(covered) : 0)
    }
    // 只有输入框会叫出键盘。离开书的那一下按钮也会失去焦点，那时去量，整章的字要白算一遍样式
    const focused = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches('input,textarea')) measure()
    }
    measure()
    screen?.addEventListener('resize', measure)
    screen?.addEventListener('scroll', measure)
    window.addEventListener('resize', measure)
    document.addEventListener('focusin', focused)
    document.addEventListener('focusout', focused)
    return () => {
      screen?.removeEventListener('resize', measure)
      screen?.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      document.removeEventListener('focusin', focused)
      document.removeEventListener('focusout', focused)
    }
  }, [height])
  return inset
}
/** 窗口大小。手机上弹出键盘、收起地址栏时不算变，免得正在看的字跳走 */
export function useViewport(): { width: number; height: number } {
  const [view, setView] = useState(size)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const changed = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const typing = document.activeElement?.matches('textarea, input')
        setView((old) => {
          const next = size()
          // 正在写字时只有高度变，是软键盘。宽度也变了，是转了屏幕、拖了窗口，照样重新排
          if (typing && next.width === old.width) return old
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
