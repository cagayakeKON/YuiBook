import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { addFavorite, type FavoriteDraft, getData, removeFavorites, run, useData } from '../../data/index.ts'
import { toast } from '../../ui/index.ts'

export const useIsSaved = (id: string): boolean => useData((s) => s.records.favorites.has(id))
/** 收藏，或者取消收藏。取消了可以马上反悔 */
export function useToggleSaved(): (draft: FavoriteDraft) => void {
  const { t } = useTranslation()
  return useCallback(
    (draft) => {
      if (!getData().records.favorites.has(draft.id)) {
        run(addFavorite(draft))
        return toast(t('message.favorited'))
      }
      const undo = run(removeFavorites({ ids: [draft.id] }))
      toast(t('message.unfavorited'), { label: t('action.undo'), run: undo })
    },
    [t],
  )
}
