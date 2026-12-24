import type { ResultRef } from '@yuibook/shared'
import { createContext, useCallback, useContext } from 'react'
import { useLocation } from 'react-router'
import { paths, useGo } from '../../navigation.ts'
import { lookup } from './store.ts'

/**
 * 结果显示在哪里：
 * page 去查询画面，返回时再回来；
 * here 已经在结果里了，就在原地换；
 * 给一个函数时，用它打开侧边的面板，不离开现在的画面（阅读时用）。
 */
export const ResultPlace = createContext<'page' | 'here' | (() => void)>('page')

/** 打开一个词、一句话。书里已经没有它了就返回 false */
export function useOpenResult(): (ref: ResultRef) => boolean {
  const place = useContext(ResultPlace)
  const { pathname } = useLocation()
  const go = useGo()
  return useCallback(
    (ref) => {
      if (place === 'here') return lookup.open(ref)
      const ok = lookup.open(ref, place === 'page' ? { fresh: true, from: pathname } : { fresh: true })
      if (!ok) return false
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
        lookup.home()
        if (place === 'page') go(paths.lookup)
        else place()
      }
      void lookup.ask(text, at ? { at } : { bookId: bookId ?? null })
    },
    [place, go, bookId],
  )
}
