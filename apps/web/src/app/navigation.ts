import { paths } from '../navigation.ts'
import { ids } from '../testids.ts'
import type { IconName } from '../ui/index.ts'

export type NavKey = 'shelf' | 'favorites' | 'lookup'
export const NAV: { key: NavKey; path: string; icon: IconName; testId: string }[] = [
  { key: 'shelf', path: paths.shelf, icon: 'library', testId: ids.app.navShelf },
  { key: 'favorites', path: paths.favorites, icon: 'bookmark', testId: ids.app.navFavorites },
  { key: 'lookup', path: paths.lookup, icon: 'search', testId: ids.app.navLookup },
]
