import { useEffect, useLayoutEffect } from 'react'
import { faceOf, useCurrentBook, useSettings } from '../data/index.ts'
import { changeLanguage } from '../i18n/index.ts'
import { fadeView } from '../navigation.ts'
import { syncNativeLayoutMetrics, syncNativeSystemBars } from '../platform/index.ts'
import { DEFAULT_SEED, seedForThemeColor, shapeVar, wearColors } from '../theme/index.ts'
import { usePageLook, useThemeColorPreview } from '../ui/index.ts'

/** 颜色一下子换好，不一块一块地变。中间是灰底配浅字，看不清 */
function atOnce(change?: () => void) {
  const root = document.documentElement
  root.dataset.instant = ''
  change?.()
  void root.offsetWidth
  requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.instant))
}

/** 把外观、主题色和语言的设置用到整个页面上 */
export function useAppearance(): void {
  const theme = useSettings((s) => s.theme)
  const themeColor = useSettings((s) => s.themeColor)
  const phoneBackground = useSettings((s) => s.phoneBackground)
  useLayoutEffect(() => {
    document.documentElement.dataset.phoneBackground = phoneBackground
  }, [phoneBackground])
  const language = useSettings((s) => s.uiLanguage)
  const pageLook = usePageLook((s) => s.look)
  const previewColor = useThemeColorPreview((s) => s.color)
  const currentBook = useCurrentBook()
  const activeLook = pageLook ?? (currentBook ? faceOf(currentBook).look : undefined)
  const effectiveSeed = seedForThemeColor(previewColor ?? themeColor) ?? activeLook?.seed ?? DEFAULT_SEED
  const effectiveShape = activeLook?.shape ?? 'sunny'

  useLayoutEffect(() => {
    const root = document.documentElement
    wearColors(root, effectiveSeed)
    const shape = shapeVar(effectiveShape)
    if (root.style.getPropertyValue('--shape') !== shape) root.style.setProperty('--shape', shape)
  }, [effectiveSeed, effectiveShape])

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
  // 系统自己换了深浅色，并把最终深浅色同步给安卓状态栏与导航栏
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const syncBars = () => {
      const isDark = theme === 'dark' || (theme === 'system' && dark.matches)
      syncNativeSystemBars(isDark)
    }
    syncBars()
    const changed = () => {
      atOnce()
      syncBars()
    }
    dark.addEventListener('change', changed)
    return () => dark.removeEventListener('change', changed)
  }, [theme])
  useEffect(() => {
    syncNativeLayoutMetrics()
  }, [])
  useEffect(() => void changeLanguage(language), [language])
  useEffect(() => {
    const id = setTimeout(() => {
      document.documentElement.dataset.ready = ''
    }, 300)
    return () => clearTimeout(id)
  }, [])
}
