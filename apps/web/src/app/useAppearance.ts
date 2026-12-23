import { useEffect, useLayoutEffect } from 'react'
import { useSettings } from '../data/index.ts'
import { changeLanguage } from '../i18n/index.ts'

/** 把外观和语言的设置用到整个页面上 */
export function useAppearance(): void {
  const theme = useSettings((s) => s.theme)
  const language = useSettings((s) => s.uiLanguage)
  useLayoutEffect(() => {
    const root = document.documentElement
    if (theme === 'system') delete root.dataset.theme
    else root.dataset.theme = theme
  }, [theme])
  useEffect(() => void changeLanguage(language), [language])
  useEffect(() => {
    const id = setTimeout(() => {
      document.documentElement.dataset.ready = ''
    }, 300)
    return () => clearTimeout(id)
  }, [])
}
