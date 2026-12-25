import { useTranslation } from 'react-i18next'
import { type FavoriteView, faceOf } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog, tagDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { lineClamp } from '../../theme/index.ts'
import { ActionMenu, BookText, type MenuControl, Seal } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'

interface RowMenuProps {
  v: FavoriteView | null
  control: MenuControl
  onOpen(v: FavoriteView): void
  onSelect(v: FavoriteView): void
}
/** 右键、长按一条时的菜单。最上面写着是哪一条 */
export function RowMenu({ v, control, onOpen, onSelect }: RowMenuProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const go = useGo()
  const { copyOne, remove } = useFavoriteActions()
  if (!v) return null
  const { place } = v
  const s = place?.book.sentences[place.index]
  return (
    <ActionMenu
      control={control}
      label={t('common:action.moreOf', { title: v.text })}
      heading={
        <>
          {v.book && <Seal face={faceOf(v.book)} size={28} />}
          <BookText lang={v.lang} style={lineClamp(2) as object}>
            {v.text}
          </BookText>
        </>
      }
      groups={[
        [
          { testId: ids.favorites.menuDetails, icon: 'chevronRight', label: t('details'), onSelect: () => onOpen(v) },
          v.kind === 'sentence' && place && s
            ? { testId: ids.favorites.menuEdit, icon: 'edit', label: t('menu.editSentence'), onSelect: () => editSentenceDialog.open({ bookId: place.book.id, sentenceId: s.id }) }
            : { testId: ids.favorites.menuEdit, icon: 'edit', label: t('menu.edit'), onSelect: () => editFavoriteDialog.open({ draft: v.record }) },
          { testId: ids.favorites.menuTag, icon: 'tag', label: t('menu.tag'), onSelect: () => tagDialog.open({ ids: [v.id] }) },
          { testId: ids.favorites.menuCopy, icon: 'copy', label: t('menu.copy'), onSelect: () => void copyOne(v) },
          place && s && { testId: ids.favorites.menuGoTo, icon: 'book', label: t('menu.goToBook'), onSelect: () => go(paths.read(place.book.id), { state: { sentenceId: s.id } }) },
        ],
        [{ testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => onSelect(v) }],
        [{ testId: ids.favorites.menuRemove, icon: 'delete', label: t('menu.remove'), danger: true, onSelect: () => remove(v) }],
      ]}
    />
  )
}
