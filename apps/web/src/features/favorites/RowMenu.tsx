import { useTranslation } from 'react-i18next'
import { type FavoriteView, faceOf, run, setWordReview } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { lineClamp } from '../../theme/index.ts'
import { ActionMenu, BookText, type MenuControl, Seal } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { useRowActions } from './useRowActions.ts'

interface RowMenuProps {
  v: FavoriteView | null
  control: MenuControl
  onOpen(v: FavoriteView): void
  onSelect(v: FavoriteView): void
}
/** 右键、长按一条时的菜单。最上面写着是哪一条 */
export function RowMenu({ v, control, onOpen, onSelect }: RowMenuProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const actions = useRowActions()
  if (!v) return null
  const { edit, tag, copy, toBook, remove } = actions(v)
  return (
    <ActionMenu
      control={control}
      label={t('common:action.moreOf', { title: v.text })}
      heading={
        <>
          {v.book && <Seal face={faceOf(v.book)} size={28} />}
          <BookText lang={v.lang} style={lineClamp(2) as object}>
            <InlineText place={v.place} text={v.text} />
          </BookText>
        </>
      }
      groups={[
        [
          { testId: ids.favorites.menuDetails, icon: 'chevronRight', label: t('details'), onSelect: () => onOpen(v) },
          v.kind === 'word' ? { testId: ids.favorites.menuReview, icon: 'finish', label: t(v.record.review ? 'practice.remove' : 'practice.add'), onSelect: () => run(setWordReview({ id: v.id, review: !v.record.review })) } : null,
          edit,
          tag,
          copy,
          toBook,
        ],
        [{ testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => onSelect(v) }],
        [remove],
      ]}
    />
  )
}
