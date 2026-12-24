import { same } from '@yuibook/shared'
import { changeSettings } from './commands/settings.ts'
import { dataStore, getData, run } from './index.ts'
import { EVERYWHERE, placeOf, readSettings, type Screen, type Settings, useSettings } from './settings.ts'

/** 不在用户眼前换，下次打开应用时才跟着换 */
const LATER: readonly (keyof Settings)[] = ['openBookId']

/**
 * 设置在本机有两份：localStorage 里的打开应用时马上能用，记录里的跟着账号同步。
 * 改了一项就写进记录；记录变了（别的设备改的）就换到画面上。只记自己换过的，没有换过的跟着应用的默认。
 */
export function followSettings(screen: Screen): void {
  const places = [EVERYWHERE, screen]
  const stored = (): Record<string, unknown> => Object.assign({}, ...places.map((id) => getData().records.settings.get(id)?.values ?? {}))
  const write = (changed: Partial<Settings>) => {
    const known = stored()
    const news = Object.entries(changed).filter(([key, value]) => !same(known[key], value))
    for (const place of places) {
      const values = Object.fromEntries(news.filter(([key]) => placeOf(key, screen) === place))
      if (Object.keys(values).length) run(changeSettings({ place, values }))
    }
  }
  /** 记录里和画面上不一样的，换到画面上 */
  const show = (skip: readonly string[]) => {
    const now = useSettings.getState()
    const news = Object.entries(readSettings(stored())).filter(([key, value]) => !skip.includes(key) && !same(now[key as keyof Settings], value))
    if (news.length) useSettings.setState(Object.fromEntries(news))
  }
  // 以前只存在 localStorage 里，把换过的记下来
  if (!places.some((id) => getData().records.settings.has(id))) {
    const [now, first] = [useSettings.getState(), useSettings.getInitialState()]
    write(Object.fromEntries((Object.keys(first) as (keyof Settings)[]).filter((key) => key !== 'nativeLang' && !same(now[key], first[key])).map((key) => [key, now[key]])))
  }
  show([])
  useSettings.subscribe((now, old) => write(Object.fromEntries((Object.keys(now) as (keyof Settings)[]).filter((key) => now[key] !== old[key]).map((key) => [key, now[key]]))))
  dataStore.subscribe(({ records: { settings } }, { records: { settings: old } }) => {
    if (settings !== old) show(LATER)
  })
}
