import { useLocation } from 'react-router'
import { lookup, useLookup } from '../features/lookup/index.ts'
import { paths, useGo } from '../navigation.ts'
import { prefersReducedMotion } from '../platform/index.ts'
import { scrollToTop } from '../ui/index.ts'
import type { NavKey } from './navigation.ts'
import { NAV } from './navigation.ts'

/** 三个主要画面。再点一次当前的那个：回到最上面，查询回到首页 */
export function useNav() {
  const go = useGo()
  const { pathname } = useLocation()
  const detail = useLookup((s) => pathname === paths.lookup && s.from === paths.favorites && (s.ref?.type === 'favorite' || s.pile[0]?.ref.type === 'favorite'))
  const current = detail ? 'favorites' : (NAV.find((n) => n.path === pathname)?.key ?? 'shelf')
  const open = (key: NavKey) => {
    const target = NAV.find((n) => n.key === key)
    if (!target) return
    if (key !== current || detail) {
      if (key === 'lookup') lookup.home()
      go(target.path)
    } else if (key === 'lookup' && useLookup.getState().status !== 'home') lookup.home()
    else scrollToTop(!prefersReducedMotion())
  }
  return { current, open }
}
