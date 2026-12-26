import { styled } from '@mui/material/styles'
import { favoriteKinds } from '@yuibook/shared'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FavoriteColumns, FavoriteFilter, FavoriteLayout, FavoriteOrder, FavoriteView } from '../../data/index.ts'
import { editFavoriteDialog, manageTagsDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, elevation, ellipsis, hideScrollbar, role, typeSize, visuallyHidden, wellColor } from '../../theme/index.ts'
import { ActionMenu, Button, IconButton, type IconName, Pressable, SearchField, useBackLayer, useMenu } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { DisplaySettings } from './DisplaySettings.tsx'
import { Source } from './Source.tsx'
import { favorites, useFavorites } from './store.ts'

const Top = styled('div')(({ theme }) => ({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 64,
  paddingTop: 17,
  '& > h1': { flex: 'none', margin: '0 4px 0 2px', fontSize: typeSize.headingSmall, lineHeight: '36px', fontWeight: 680, letterSpacing: '.02em' },
  '& > i': { flex: 1 },
  '& > .count': { minWidth: 0, margin: 0, fontSize: typeSize.body, lineHeight: '22px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', '& > small': { display: 'block', fontSize: typeSize.captionSmall, lineHeight: '18px', fontWeight: 400, color: role('on-surface-variant'), ...ellipsis } },
  [theme.breakpoints.up('lg')]: { paddingTop: 22, minHeight: 70 },
  [theme.breakpoints.down('sm')]: { gap: 1, minHeight: 56, padding: '8px 0 0 6px', '& > h1': { margin: '0 2px 0 0', fontSize: typeSize.title } },
}))
const Search = styled(SearchField)(({ theme }) => ({
  '&&': { flex: '0 1 32%', minWidth: 150, maxWidth: 480, minHeight: 40, height: 40, gap: 9, padding: '0 4px 0 13px', background: role('paper'), boxShadow: `inset 0 0 0 1px ${role('outline-variant')}`, fontSize: typeSize.caption },
  '&&.Mui-focused': { boxShadow: `inset 0 0 0 2px ${role('primary')}` },
  '& > svg': { width: 19, height: 19 },
  // 看得见的矮一点，上下各多点得到一点
  '&&::after': { content: '""', position: 'absolute', zIndex: -1, inset: '-2px 0' },
  isolation: 'isolate',
  [theme.breakpoints.down('sm')]: { '&&': { flex: 1, maxWidth: 'none', minHeight: 44, height: 44, fontSize: typeSize.body } },
}))
const SearchRow = styled('div')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 0 2px 6px',
})
const Tools = styled('div')(({ theme }) => ({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
  margin: '3px 0 11px',
  '& > i': { flex: 1 },
  [theme.breakpoints.down('sm')]: { gap: 0, margin: '1px -4px 7px 6px' },
}))
/** 四种内容各是一个词，选中的下面有一道线 */
const Kinds = styled('div')(({ theme }) => ({
  ...hideScrollbar,
  display: 'flex',
  gap: 26,
  minWidth: 0,
  padding: '0 4px',
  overflow: 'auto hidden',
  '& > button': {
    position: 'relative',
    flex: 'none',
    display: 'flex',
    alignItems: 'baseline',
    gap: 6,
    minHeight: 44,
    padding: '11px 0',
    fontSize: typeSize.bodySmall,
    lineHeight: '22px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: role('on-surface-variant'),
    background: 'none',
    '& > small': { fontSize: typeSize.captionSmall, fontWeight: 400, fontVariantNumeric: 'tabular-nums' },
  },
  '& > button::after': { content: '""', position: 'absolute', inset: '0 -10px' },
  // 两头的不往外伸，不然整行能横着滚一点点
  '& > button:first-of-type::after': { left: -4 },
  '& > button:last-of-type::after': { right: 0 },
  '& > button[aria-pressed=true]': { color: role('primary'), fontWeight: 650, '& > small': { fontWeight: 550 }, '&::before': { content: '""', position: 'absolute', inset: 'auto 2px 1px', height: 3, borderRadius: corner.joint, background: 'currentColor' } },
  [theme.breakpoints.down('sm')]: {
    gap: 17,
    marginLeft: -10,
    padding: '0 0 0 10px',
    '& > button': { gap: 3, fontSize: typeSize.caption, '&::after': { inset: '0 -8px' } },
    '& > button:first-of-type::after': { left: -10 },
    // 字母写的名字长，四个词和旁边两个图标要放在一行里
    '&:not(:lang(zh))': { gap: 10, '& > button': { minWidth: 29 }, '& > button:not(:first-of-type)::after': { left: -5 }, '& > button:not(:last-of-type)::after': { right: -5 } },
    // 有几条也只写选中的那一种
    '&:not(:lang(zh)) > button[aria-pressed=false] > small': { width: 1, marginLeft: -4, overflow: 'hidden', opacity: 0 },
  },
}))
const Sort = styled(Button)({ height: 40, padding: '0 9px', gap: 6, fontSize: typeSize.captionSmall, fontWeight: 400, '--text-fg': role('on-surface-variant'), '& > .MuiButton-startIcon > svg': { width: 18, height: 18 } })
const Columns = styled('div')({
  flex: 'none',
  display: 'flex',
  gap: 2,
  padding: 3,
  marginLeft: 6,
  borderRadius: corner.panel,
  background: wellColor,
  '& > button': { width: 42, height: 34, borderRadius: corner.control, '--icon-fg': role('on-surface-variant'), '&::after': { inset: '-5px -1px' } },
  '& > button[aria-pressed=true]': { '--pressed-fg': role('primary'), backgroundColor: `light-dark(${role('paper')},${role('surface-container-highest')})`, boxShadow: elevation.low, '& > svg': { strokeWidth: 2.3 } },
  // 选了它，现在放不下
  '& > button[data-kept]': { '--icon-fg': role('primary') },
})
const Hidden = styled('h1')({ '&&': visuallyHidden })
const ICONS: Record<FavoriteColumns, IconName> = { 1: 'oneColumn', 2: 'twoColumns', 3: 'threeColumns' }
const ORDERS: FavoriteOrder[] = ['recent', 'oldest', 'book']

export interface HeaderProps {
  all: FavoriteView[]
  /** 只差种类没有筛 */
  found: FavoriteView[]
  shown: FavoriteView[]
  filter: FavoriteFilter
  samples: number
  layout: FavoriteLayout
  /** 选了几栏，和现在真的排了几栏 */
  chosen: FavoriteColumns
  columns: FavoriteColumns
  onColumns(n: FavoriteColumns): void
  onKind(kind: FavoriteFilter['kind']): void
  onOrder(order: FavoriteOrder): void
  /** 正在选多条时，选了几条、其中几条现在看不见 */
  picking: { count: number; hidden: number; every: boolean; onAll(): void; onExit(): void } | null
}
export function Header({ all, found, shown, filter, samples, layout, chosen, columns, onColumns, onKind, onOrder, picking }: HeaderProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const more = useMenu()
  const sort = useMenu()
  const { copyTable, clearSamples } = useFavoriteActions()
  const phone = layout === 'phone'
  // 手机上平时只是一个图标，点开以后占住标题那一行；从宽屏带搜索词切到手机时保持可见并可直接清空
  const [opened, setOpened] = useState(filter.query !== '')
  if (phone && filter.query !== '' && !opened) setOpened(true)
  if (!phone && opened) setOpened(false)
  const searching = phone && (opened || filter.query !== '')
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const closing = useRef(false)
  const endSearch = () => {
    closing.current = true
    favorites.filter({ query: '' })
    setOpened(false)
  }
  useBackLayer(searching, endSearch)
  useEffect(() => {
    if (searching && !useFavorites.getState().filter.query) input.current?.focus({ preventScroll: true })
    if (!searching && closing.current) {
      closing.current = false
      opener.current?.focus({ preventScroll: true })
    }
  }, [searching])
  // 从“更多”菜单开始选的，那个按钮已经收起来了，焦点接到这里
  const exit = useRef<HTMLButtonElement>(null)
  const started = picking !== null
  useEffect(() => {
    if (started && useFavorites.getState().last === null) exit.current?.focus({ preventScroll: true })
  }, [started])

  const add = () =>
    editFavoriteDialog.open({
      ...(filter.kind === 'all' ? {} : { kind: filter.kind }),
      tags: filter.tagId ? [filter.tagId] : [],
      onSaved: favorites.added,
    })
  // 标题的位置让给了别的，读屏软件还是要知道这是哪一页
  const hiddenTitle = <Hidden>{t('title')}</Hidden>
  const field = <Search testId={ids.favorites.search} label={t('search')} placeholder={t('searchHint')} clearLabel={t('common:action.clear')} value={filter.query} onChange={(query) => favorites.filter({ query })} inputRef={input} {...(searching ? { onEscape: endSearch } : {})} />
  const openSearch = <IconButton ref={opener} testId={ids.favorites.searchOpen} icon="search" iconSize={22} label={t('search')} onClick={() => setOpened(true)} />
  const source = <Source all={all} filter={filter} count={shown.length} brief={phone && picking !== null} />
  const order = t(`order.${filter.order}`)
  const [display, setDisplay] = useState(false)
  const every = picking?.every
  return (
    <header>
      <Top {...(picking ? { role: 'toolbar', 'aria-label': t('pick.label'), 'data-testid': ids.favorites.pickBar } : {})}>
        {picking ? (
          <>
            {hiddenTitle}
            <IconButton ref={exit} testId={ids.favorites.pickExit} icon="close" label={t('pick.exit')} onClick={picking.onExit} />
            <p className="count" aria-live="polite" aria-atomic="true" data-testid={ids.favorites.pickCount}>
              {t(picking.count ? 'pick.count' : 'pick.none', { count: picking.count })}
              {picking.hidden > 0 && <small>{t('pick.hidden', { count: picking.hidden })}</small>}
            </p>
            <i />
            {phone ? !searching && openSearch : field}
            {source}
            <Button testId={ids.favorites.pickAll} aria-label={t(every ? 'pick.nothing' : 'pick.all')} disabled={!shown.length} onClick={picking.onAll}>
              {t(every ? 'pick.nothing' : phone ? 'pick.allShort' : 'pick.all')}
            </Button>
          </>
        ) : searching ? (
          <>
            {hiddenTitle}
            <IconButton testId={ids.favorites.searchClose} icon="back" label={t('searchEnd')} onClick={endSearch} />
            {field}
          </>
        ) : (
          <>
            <h1>{t('title')}</h1>
            {source}
            <i />
            {phone ? openSearch : field}
            <IconButton testId={ids.favorites.more} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={more.open} />
            {phone ? (
              <IconButton testId={ids.favorites.add} icon="plus" tone="tonal" label={t('add')} onClick={add} />
            ) : (
              <Button testId={ids.favorites.add} variant="filled" icon="plus" aria-label={t('add')} onClick={add}>
                {t('addShort')}
              </Button>
            )}
          </>
        )}
      </Top>
      {picking && searching && (
        <SearchRow>
          <IconButton testId={ids.favorites.searchClose} icon="back" label={t('searchEnd')} onClick={endSearch} />
          {field}
        </SearchRow>
      )}
      <Tools>
        <Kinds data-testid={ids.favorites.kinds} role="group" aria-label={t('kinds')}>
          {(['all', ...favoriteKinds] as const).map((kind) => (
            <Pressable key={kind} data-testid={ids.favorites.kind} data-id={kind} aria-pressed={filter.kind === kind} onClick={() => onKind(kind)}>
              {t(`common:kind.${kind}`)}
              <small>{kind === 'all' ? found.length : found.filter((v) => v.kind === kind).length}</small>
            </Pressable>
          ))}
        </Kinds>
        <i />
        {!picking && (
          <>
            {phone ? (
              <IconButton testId={ids.favorites.sort} icon="sort" iconSize={20} label={t('order.label', { name: order })} aria-haspopup="menu" onClick={sort.open} />
            ) : (
              <Sort testId={ids.favorites.sort} icon="sort" aria-label={t('order.label', { name: order })} aria-haspopup="menu" onClick={sort.open}>
                {order}
              </Sort>
            )}
            {phone ? (
              <Button testId={ids.favorites.display} icon="twoColumns" sx={{ minWidth: 0, paddingInline: 1, height: 44, fontSize: typeSize.caption, whiteSpace: 'nowrap', color: role('on-surface-variant') }} onClick={() => setDisplay(true)}>
                {t('display.show')}
              </Button>
            ) : (
              <Columns role="group" aria-label={t('columns.label')}>
                {([1, 2, 3] as const).map((n) => (
                  <IconButton
                    key={n}
                    testId={ids.favorites.columns}
                    data-id={n}
                    data-kept={chosen === n && columns !== n ? '' : undefined}
                    icon={ICONS[n]}
                    iconSize={18}
                    pressed={columns === n}
                    label={chosen === n && columns !== n ? t('columns.kept', { name: t(`columns.${n}`) }) : t(`columns.${n}`)}
                    onClick={() => onColumns(n)}
                  />
                ))}
              </Columns>
            )}
          </>
        )}
      </Tools>
      {phone && display && <DisplaySettings list={shown} columns={columns} onColumns={onColumns} onClose={() => setDisplay(false)} />}
      <ActionMenu control={sort} label={t('order.title')} groups={[ORDERS.map((o) => ({ testId: ids.favorites.order, id: o, label: t(`order.${o}`), checked: filter.order === o, onSelect: () => onOrder(o) }))]} />
      <ActionMenu
        control={more}
        label={t('common:action.more')}
        groups={[
          [
            { testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => favorites.startPicking() },
            shown.length > 0 && { testId: ids.favorites.menuCopyAll, icon: 'copy', label: t('menu.copyAll'), onSelect: () => void copyTable(shown) },
            { testId: ids.favorites.menuTags, icon: 'tag', label: t('menu.manageTags'), onSelect: () => manageTagsDialog.open(null) },
          ],
          [
            (samples > 0 || filter.mine) && { testId: ids.favorites.mine, icon: 'user', label: t(filter.mine ? 'showAll' : 'mine'), onSelect: () => favorites.filter({ mine: !filter.mine }) },
            samples > 0 && { testId: ids.favorites.clearSamples, icon: 'delete', label: t('clearSamples', { count: samples }), onSelect: clearSamples },
          ],
        ]}
      />
    </header>
  )
}
