import type { ResultRef } from '@yuibook/shared'
import { createContext, useCallback, useContext } from 'react'
import { useLocation } from 'react-router'
import { paths, useGo } from '../../navigation.ts'
import { lookup } from './store.ts'

/**
 * 结果显示在哪里：
 * page 去查询画面；
 * here 已经在结果里了，就在原地换；
 * 给一个函数时，用它打开侧边的面板，不离开现在的画面（阅读时用）。
 * 不是 here 的都记成直接点进来的，退到头时回到原来的地方。
 */
export const ResultPlace = createContext<'page' | 'here' | (() => void)>('page')

/** 打开一个词、一句话。书里已经没有它了就返回 false。asked 是点了“查这个词”，翻看收藏时只有这样才去问 AI */
export function useOpenResult(): (ref: ResultRef, asked?: boolean) => boolean {
  const place = useContext(ResultPlace)
  const { pathname } = useLocation()
  const go = useGo()
  return useCallback(
    (ref, asked = false) => {
      if (place === 'here') return lookup.open(ref, { asked })
      if (!lookup.open(ref, place === 'page' ? { direct: true, asked, from: pathname } : { direct: true, asked })) return false
      if (place === 'page') go(paths.lookup)
      else place()
      return true
    },
    [place, pathname, go],
  )
}
/** 去查一段文字。at 是从书里的哪一句选的 */
export function useAsk(bookId?: string): (text: string, at?: { bookId: string; sentenceId: string }) => void {
  const place = useContext(ResultPlace)
  const go = useGo()
  return useCallback(
    (text, at) => {
      if (place !== 'here') {
        lookup.enter()
        if (place === 'page') go(paths.lookup)
        else place()
      }
      void lookup.ask(text, at ? { at } : { bookId: bookId ?? null })
    },
    [place, go, bookId],
  )
}
