import { useLocation } from 'react-router'
import { favorites } from '../features/favorites/index.ts'
import { lookup, useLookup } from '../features/lookup/index.ts'
import { showSection } from '../features/settings/index.ts'
import { paths, useGo } from '../navigation.ts'
import { prefersReducedMotion } from '../platform/index.ts'
import { scrollToTop } from '../ui/index.ts'
import type { NavKey } from './navigation.ts'
import { NAV } from './navigation.ts'

/** 再点当前栏目回到顶部，查询和设置回到各自的首页。 */
export function useNav(destinations = NAV) {
  const go = useGo()
  const { pathname } = useLocation()
  const detail = useLookup((s) => pathname === paths.lookup && s.from === paths.favorites && (s.ref?.type === 'favorite' || s.pile[0]?.ref.type === 'favorite'))
  const current = detail ? 'favorites' : (destinations.find((n) => n.path === pathname)?.key ?? 'shelf')
  const open = (key: NavKey) => {
    const target = destinations.find((n) => n.key === key)
    if (!target) return
    if (key !== current || detail) {
      if (key === 'lookup') lookup.home()
      go(target.path)
    } else if (key === 'lookup' && useLookup.getState().status !== 'home') lookup.home()
    else if (key !== 'favorites' || !favorites.leaveDetail()) {
      if (key === 'settings') showSection(null)
      scrollToTop(!prefersReducedMotion())
    }
  }
  return { current, open }
}
