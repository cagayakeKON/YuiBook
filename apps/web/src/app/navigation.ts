import { paths } from '../navigation.ts'
import { ids } from '../testids.ts'
import type { IconName } from '../ui/index.ts'

export type NavKey = 'shelf' | 'favorites' | 'lookup' | 'settings'
type Destination = { key: NavKey; path: string; icon: IconName; testId: string }
export const NAV: Destination[] = [
  { key: 'shelf', path: paths.shelf, icon: 'library', testId: ids.app.navShelf },
  { key: 'favorites', path: paths.favorites, icon: 'bookmark', testId: ids.app.navFavorites },
  { key: 'lookup', path: paths.lookup, icon: 'ask', testId: ids.app.navLookup },
]
export const PHONE_NAV: Destination[] = [...NAV, { key: 'settings', path: paths.settings, icon: 'settings', testId: ids.app.settings }]
