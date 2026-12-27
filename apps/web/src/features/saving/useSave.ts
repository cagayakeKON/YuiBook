import { type FavoriteRecord, hasPersonalContent, hasSource, sourceKey } from '@yuibook/shared'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { addFavorite, type FavoriteDraft, getData, holdPictures, removeSource, run, useData } from '../../data/index.ts'
import { createDialogStore, toast } from '../../ui/index.ts'

export const useIsSaved = (draft: FavoriteDraft): boolean =>
  useData((s) => {
    const f = s.records.favorites.get(draft.id)
    return !!f && hasSource(f, draft)
  })
export const lastSource = createDialogStore<{ record: FavoriteRecord; submit: () => void }>()

export function useToggleSaved(): (draft: FavoriteDraft) => void {
  const { t } = useTranslation()
  return useCallback(
    (draft) => {
      const { favorites, notes } = getData().records
      const record = favorites.get(draft.id)
      if (!record || !hasSource(record, draft)) {
        run(addFavorite(draft))
        return toast(t('message.favorited'))
      }
      const note = notes.get(draft.id)
      const submit = () => {
        const current = getData().records
        if (current.favorites.get(draft.id) !== record || current.notes.get(draft.id) !== note) return
        const release = holdPictures([record])
        const undo = run(removeSource({ id: draft.id, key: sourceKey(draft), updatedAt: record.updatedAt }))
        toast(t('message.unfavorited'), {
          label: t('action.undo'),
          run: () => {
            undo()
            release()
          },
          discard: release,
        })
      }
      if (!record.otherSources?.length && (note?.text || note?.others?.length || hasPersonalContent(record))) lastSource.open({ record, submit })
      else submit()
    },
    [t],
  )
}
