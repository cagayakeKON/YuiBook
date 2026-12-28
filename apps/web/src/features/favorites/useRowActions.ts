import { useTranslation } from 'react-i18next'
import { type FavoriteView, favoriteTarget } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog, tagDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import type { Action } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { favorites, useFavorites } from './store.ts'

/** 对一条能做的事。列表的菜单和详情的菜单用同一份 */
export function useRowActions() {
  const { t } = useTranslation('favorites')
  const go = useGo()
  const { copyOne, remove } = useFavoriteActions()
  return (v: FavoriteView) => {
    const { place } = v
    const s = place?.book.sentences[place.index]
    const edit: Action =
      v.kind === 'sentence' && place && s
        ? { testId: ids.favorites.menuEdit, icon: 'edit', label: t('menu.editSentence'), onSelect: () => editSentenceDialog.open({ bookId: place.book.id, sentenceId: s.id }) }
        : {
            testId: ids.favorites.menuEdit,
            icon: 'edit',
            label: t('menu.edit'),
            // 改了写法或读音，编号会变，正在看的详情跟着过去
            onSelect: () => editFavoriteDialog.open({ draft: v.record, onSaved: (id) => useFavorites.getState().open === v.id && favorites.show(id) }),
          }
    return {
      edit,
      tag: { testId: ids.favorites.menuTag, icon: 'tag', label: t('menu.tag'), onSelect: () => tagDialog.open({ ids: [v.id] }) } satisfies Action,
      copy: { testId: ids.favorites.menuCopy, icon: 'copy', label: t('menu.copy'), onSelect: () => void copyOne(v) } satisfies Action,
      toBook: place && s ? ({ testId: ids.favorites.menuGoTo, icon: 'book', label: t('menu.goToBook'), onSelect: () => go(paths.read(place.book.id), { state: favoriteTarget(s, v.record) }) } satisfies Action) : null,
      remove: { testId: ids.favorites.menuRemove, icon: 'delete', label: t('menu.remove'), danger: true, onSelect: () => remove(v) } satisfies Action,
    }
  }
}
