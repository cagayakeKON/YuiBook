import { useSyncExternalStore } from 'react'
import { setSettings, themeFor, useSettings } from '../../data/index.ts'

const dark = matchMedia('(prefers-color-scheme: dark)')
const watch = (f: () => void) => {
  dark.addEventListener('change', f)
  return () => dark.removeEventListener('change', f)
}
/** 现在是不是深色 */
export function useDark(): boolean {
  const system = useSyncExternalStore(watch, () => dark.matches)
  const theme = useSettings((s) => s.theme)
  return theme === 'system' ? system : theme === 'dark'
}
export const setDark = (on: boolean): void => setSettings({ theme: themeFor(on, dark.matches) })
