import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { asTable, clearSampleFavorites, type FavoriteView, removeFavorites, run } from '../../data/index.ts'
import type { Clip } from '../../engine/playback.ts'
import { copyText } from '../../platform/index.ts'
import { toast } from '../../ui/index.ts'
import { clipOf, player } from '../player/index.ts'

/** 一条收藏的原句。书在就从录音里放，不在就念出来 */
export const clipFor = (v: FavoriteView): Clip => (v.place ? clipOf(v.place.book, v.place.index, v.sentence || v.text) : { text: v.sentence || v.text, lang: v.lang })

export function useFavoriteActions() {
  const { t } = useTranslation(['favorites', 'common'])
  return useMemo(() => {
    const undoable = (text: string, undo: () => void) => toast(text, { label: t('common:action.undo'), run: undo })
    const copy = async (text: string, done: string) => toast((await copyText(text)) ? done : t('common:message.copyFailed'))
    return {
      /** 同一句话只放一次 */
      playAll(list: FavoriteView[]) {
        const seen = new Set<string>()
        player.playClips(list.map(clipFor).filter((c) => !seen.has(c.text) && seen.add(c.text)))
      },
      copyTable: (list: FavoriteView[]) => copy(asTable(list), t('copied', { count: list.length })),
      copyOne: (v: FavoriteView) => copy(asTable([v]).split('\t').filter(Boolean).join('\n'), t('common:message.copied')),
      remove: (v: FavoriteView) => undoable(t('common:message.unfavorited'), run(removeFavorites({ ids: [v.id] }))),
      removeAll: (ids: string[]) => undoable(t('pick.removed', { count: ids.length }), run(removeFavorites({ ids }))),
      clearSamples: () => undoable(t('samplesCleared'), run(clearSampleFavorites({}))),
    }
  }, [t])
}
