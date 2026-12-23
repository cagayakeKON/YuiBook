import { useEffect, useLayoutEffect } from 'react'
import { useSettings } from '../data/index.ts'
import { changeLanguage } from '../i18n/index.ts'
import { fadeView } from '../navigation.ts'

/** 颜色一下子换好，不一块一块地变。中间是灰底配浅字，看不清 */
function atOnce(change?: () => void) {
  const root = document.documentElement
  root.dataset.instant = ''
  change?.()
  void root.offsetWidth
  requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.instant))
}

/** 把外观和语言的设置用到整个页面上 */
export function useAppearance(): void {
  const theme = useSettings((s) => s.theme)
  const language = useSettings((s) => s.uiLanguage)
  useLayoutEffect(() => {
    const root = document.documentElement
    if ((root.dataset.theme ?? 'system') === theme) return
    const change = () => {
      if (theme === 'system') delete root.dataset.theme
      else root.dataset.theme = theme
    }
    // 刚打开时直接用上；之后是整个画面一起淡过去
    if (root.dataset.ready === undefined) change()
    else fadeView(() => atOnce(change))
  }, [theme])
  // 系统自己换了深浅色
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const changed = () => atOnce()
    dark.addEventListener('change', changed)
    return () => dark.removeEventListener('change', changed)
  }, [])
  useEffect(() => void changeLanguage(language), [language])
  useEffect(() => {
    const id = setTimeout(() => {
      document.documentElement.dataset.ready = ''
    }, 300)
    return () => clearTimeout(id)
  }, [])
}
