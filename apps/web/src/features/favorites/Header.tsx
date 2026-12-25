import { styled } from '@mui/material/styles'
import { favoriteKinds } from '@yuibook/shared'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteFilter, type FavoriteView, filterFavorites } from '../../data/index.ts'
import { editFavoriteDialog, manageTagsDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { ellipsis, fadeBelow } from '../../theme/index.ts'
import { ActionMenu, IconButton, SearchField, Segmented, useMenu } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { Display } from './Display.tsx'
import { FilterButton } from './Filter.tsx'
import { favorites } from './store.ts'

/** 够宽就一行。往下翻时，窄的只把最后一行留在上面：iPad 留种类和搜索，手机留种类 */
const Bar = styled('header')(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 4,
  display: 'grid',
  gridTemplate: '"title kinds search tools" 52px / auto auto minmax(200px,1fr) auto',
  alignItems: 'center',
  gap: '8px 20px',
  margin: '0 -12px',
  padding: '8px 12px',
  background: 'var(--ground)',
  '&::after': fadeBelow('var(--ground)'),
  '& > h1': { gridArea: 'title', ...theme.typography.h1, ...ellipsis },
  '& > .kinds': { gridArea: 'kinds', minWidth: 0 },
  '& > .search': { gridArea: 'search', justifySelf: 'end', width: '100%', maxWidth: 460, display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, '& > :first-child': { flex: 1, minWidth: 0 } },
  '& > .tools': { gridArea: 'tools', display: 'flex', gap: 4, marginRight: -4 },
  [theme.containerQueries('page').down(960)]: {
    top: -52,
    // 种类和搜索放得下就在一行。字特别长时搜索自己占一行，不会挤得没法用
    display: 'flex',
    flexWrap: 'wrap',
    '& > h1': { flex: '1 0 calc(100% - 172px)', minWidth: 0, lineHeight: '44px' },
    '& > .tools': { order: 1 },
    '& > .kinds': { order: 2 },
    '& > .search': { order: 3, flex: '1 1 188px', minHeight: 52, maxWidth: 'none' },
  },
  [theme.containerQueries('page').down(600)]: {
    top: -112,
    display: 'grid',
    gridTemplate: '"title tools" 44px "search search" 52px "kinds kinds" 44px / minmax(0,1fr) auto',
    '& > .kinds': { display: 'flex' },
  },
}))

interface HeaderProps {
  all: FavoriteView[]
  shown: FavoriteView[]
  filter: FavoriteFilter
  /** 正在选多条：右上角的几个先收起来，找和筛选照样能用 */
  picking: boolean
}
export function Header({ all, shown, filter, picking }: HeaderProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const menu = useMenu()
  const { copyTable } = useFavoriteActions()
  const kinds = useMemo(() => {
    const found = filterFavorites(all, { ...filter, kind: 'all' })
    return (['all', ...favoriteKinds] as const).map((kind) => ({ value: kind, label: t(`common:kind.${kind}`), count: kind === 'all' ? found.length : found.filter((v) => v.kind === kind).length }))
  }, [all, filter, t])
  const add = () =>
    editFavoriteDialog.open({
      ...(filter.kind === 'all' ? {} : { kind: filter.kind }),
      tags: filter.tagId ? [filter.tagId] : [],
      onSaved() {
        // 新加的一定要看得见
        favorites.filter({ query: '', bookId: '', by: '', kind: 'all' })
      },
    })
  return (
    <Bar data-stuck="">
      <h1>{t('title')}</h1>
      <Segmented className="kinds" testId={ids.favorites.kind} label={t('kinds')} value={filter.kind} onChange={(kind) => favorites.filter({ kind })} options={kinds} />
      <div className="search">
        <SearchField testId={ids.favorites.search} label={t('search')} placeholder={t('searchHint')} clearLabel={t('common:action.clear')} value={filter.query} onChange={(query) => favorites.filter({ query })} />
        <FilterButton all={all} filter={filter} />
      </div>
      {!picking && (
        <div className="tools">
          <Display />
          <IconButton testId={ids.favorites.more} icon="more" size="medium" label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
          <IconButton testId={ids.favorites.add} icon="plus" size="medium" tone="tonal" label={t('add')} onClick={add} />
        </div>
      )}
      <ActionMenu
        control={menu}
        label={t('common:action.more')}
        groups={[
          [
            { testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => favorites.startPicking() },
            { testId: ids.favorites.menuCopyAll, icon: 'copy', label: t('menu.copyAll'), onSelect: () => shown.length > 0 && void copyTable(shown) },
            { testId: ids.favorites.menuTags, icon: 'tag', label: t('menu.manageTags'), onSelect: () => manageTagsDialog.open(null) },
          ],
        ]}
      />
    </Bar>
  )
}
