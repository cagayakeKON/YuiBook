import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { asTable, clearSampleFavorites, type FavoriteView, removeFavorites, run } from '../../data/index.ts'
import type { Clip } from '../../engine/playback.ts'
import { copyText } from '../../platform/index.ts'
import { toast } from '../../ui/index.ts'
import { clipOf } from '../player/index.ts'

/** 一条收藏的原句。书在就从录音里放，不在就念出来。只放这一句，放完就停 */
export const clipFor = (v: FavoriteView): Clip => (v.place ? clipOf(v.place.book, v.place.index, v.sentence || v.text) : { text: v.sentence || v.text, lang: v.lang })

export function useFavoriteActions() {
  const { t } = useTranslation(['favorites', 'common'])
  return useMemo(() => {
    const undoable = (text: string, undo: () => void) => toast(text, { label: t('common:action.undo'), run: undo })
    const copy = async (text: string, done: string) => toast((await copyText(text)) ? done : t('common:message.copyFailed'))
    return {
      copyTable: (list: FavoriteView[], hidden = 0) => copy(asTable(list), hidden > 0 ? t('copiedHidden', { count: list.length, hidden }) : t('copied', { count: list.length })),
      copyOne: (v: FavoriteView) => copy(asTable([v]).split('\t').filter(Boolean).join('\n'), t('common:message.copied')),
      remove: (v: FavoriteView) => undoable(t('common:message.unfavorited'), run(removeFavorites({ ids: [v.id] }))),
      removeAll: (ids: string[], hidden = 0) => undoable(hidden > 0 ? t('pick.removedHidden', { count: ids.length, hidden }) : t('pick.removed', { count: ids.length }), run(removeFavorites({ ids }))),
      clearSamples: () => undoable(t('samplesCleared'), run(clearSampleFavorites({}))),
    }
  }, [t])
}
