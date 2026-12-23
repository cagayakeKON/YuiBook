import { useLayoutEffect } from 'react'
import { shapeVar, wearColors } from '../theme/index.ts'
import type { BookFace } from './face.ts'

/** 整个画面穿上这本书的颜色。一个画面只穿一本书的 */
export function usePageColors(look: BookFace['look'] | undefined): void {
  useLayoutEffect(() => {
    if (!look) return
    const root = document.documentElement
    wearColors(root, look.seed)
    root.style.setProperty('--shape', shapeVar(look.shape))
  }, [look])
}
