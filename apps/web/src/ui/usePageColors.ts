import { type CSSProperties, useLayoutEffect } from 'react'
import { create } from 'zustand'
import type { BookFace } from './face.ts'

/** 当前页面对应的书籍外观，供外壳按“跟随当前书 / 手动主题色”统一套用 */
export const usePageLook = create<{ look: BookFace['look'] | undefined }>(() => ({ look: undefined }))

/** 拖动自定义颜色选择器时的实时预览色，提交或关闭后清空 */
export const useThemeColorPreview = create<{ color: string | null }>(() => ({ color: null }))

export function setThemeColorPreview(color: string | null): void {
  useThemeColorPreview.setState({ color })
}

/** 登记当前画面对应哪本书的样子。一个画面只穿一本书的 */
export function usePageColors(look: BookFace['look'] | undefined): void {
  useLayoutEffect(() => {
    usePageLook.setState({ look })
  }, [look])
}

/** 书内菜单和弹窗可以通过 Portal 画到正文之外。离开当前阅读页时撤下这层颜色。 */
const popupColors = create<{ style: CSSProperties | undefined }>(() => ({ style: undefined }))
export function useReadingPopups(style: CSSProperties | undefined) {
  useLayoutEffect(() => {
    popupColors.setState({ style })
    return () => {
      if (popupColors.getState().style === style) popupColors.setState({ style: undefined })
    }
  }, [style])
}
export const usePopupColors = () => popupColors((s) => s.style)
