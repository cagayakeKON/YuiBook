import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { onArrive } from '../../data/sync/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { toast } from '../../ui/index.ts'
import { settingsVisible } from '../settings/index.ts'
import { type Arrival, arrival } from './arrivals.ts'
import { favorites } from './store.ts'

/** 外面的 AI 存了东西：应用开着，就在底下说一声，点了去收藏里看 */
export function useArrivals(): void {
  const { t } = useTranslation('apps')
  const go = useGo()
  const now = useRef({ t, go })
  now.current = { t, go }
  useEffect(() => {
    let last: Arrival | null = null
    return onArrive((writes) => {
      const next = arrival(writes, last, Date.now())
      if (!next || settingsVisible()) return
      last = next
      const { by, count } = next
      const { t: say, go: goTo } = now.current
      toast(say(next.words ? 'arrived.words' : 'arrived.add', { by, count }), {
        label: say('arrived.see'),
        passing: true,
        unasked: true,
        run() {
          favorites.onlyBy(by)
          goTo(paths.favorites)
        },
      })
    })
  }, [])
}
