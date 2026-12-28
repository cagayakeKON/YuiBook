import { styled } from '@mui/material/styles'
import { favoriteKinds } from '@yuibook/shared'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FavoriteColumns, FavoriteFilter, FavoriteLayout, FavoriteOrder, FavoriteView } from '../../data/index.ts'
import { editFavoriteDialog, manageTagsDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, ellipsis, hideScrollbar, role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { ActionMenu, Button, IconButton, Pressable, SearchField, useBackLayer, useMenu } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { DisplaySettings } from './DisplaySettings.tsx'
import { Source } from './Source.tsx'
import { favorites, useFavorites } from './store.ts'
import type { PagerState } from './usePager.ts'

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
  [theme.breakpoints.down('sm')]: {
    gap: 2,
    minHeight: 64,
    padding: '6px 0 0 var(--inset)',
    '& > h1': { margin: '0 4px 0 0', fontWeight: 710, fontSize: 'clamp(23px,6.95vw,27px)', lineHeight: 1.3 },
    '&:not(:lang(zh)) > h1': { fontSize: 'clamp(18px,5.9vw,25px)', flexShrink: 1, minWidth: 0, ...ellipsis },
    '& .horizontal svg': { transform: 'rotate(90deg)' },
    '&[role=toolbar]': { minHeight: 64 },
  },
}))
const Search = styled(SearchField)(({ theme }) => ({
  '&&': { flex: '0 1 32%', minWidth: 150, maxWidth: 480, minHeight: 40, height: 40, gap: 9, padding: '0 4px 0 13px', background: role('paper'), boxShadow: `inset 0 0 0 1px ${role('outline-variant')}`, fontSize: typeSize.caption },
  '&&.Mui-focused': { boxShadow: `inset 0 0 0 2px ${role('primary')}` },
  '& > svg': { width: 19, height: 19 },
  // 看得见的矮一点，上下各多点得到一点
  '&&::after': { content: '""', position: 'absolute', zIndex: -1, inset: '-2px 0' },
  isolation: 'isolate',
  [theme.breakpoints.down('sm')]: { '&&': { flex: 1, maxWidth: 'none', marginRight: 'var(--inset)', minHeight: 46, height: 46, fontSize: typeSize.body, paddingInline: 2, gap: 2, '& > button': { width: 44, height: 44, '&::after': { inset: 0 } } } },
}))
const SearchRow = styled('div')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 0 2px var(--inset)',
})
const Tools = styled('div')(({ theme }) => ({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
  margin: '3px 0 11px',
  '& > i': { flex: 1 },
  [theme.breakpoints.down('sm')]: {
    position: 'relative',
    gap: 0,
    minHeight: 51,
    margin: '0 0 2px var(--inset)',
    '&::after': { content: '""', position: 'absolute', inset: 'auto var(--inset) 1px 0', height: 1, background: `color-mix(in srgb,${role('on-surface')} 12%,transparent)`, pointerEvents: 'none' },
    '& > i': { flex: '0 0 clamp(8px,3.4vw,18px)' },
    '& > .eye': { position: 'relative', '--icon-fg': role('primary'), '&::before': { content: '""', position: 'absolute', left: -1, height: 18, width: 1, background: role('outline-variant') } },
  },
}))
/** 四种内容各是一个词，选中的下面有一道线；手机端由同步插值的滑块指示线接管 */
const Kinds = styled('div')(({ theme }) => ({
  ...hideScrollbar,
  position: 'relative',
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
  '&[data-slider] > button[aria-pressed=true]::before': { display: 'none' },
  [theme.breakpoints.down('sm')]: {
    gap: 3,
    flex: '1 1 auto',
    alignSelf: 'stretch',
    justifyContent: 'space-between',
    marginLeft: -2,
    padding: 0,
    '& > button': { gap: 4, minWidth: 44, padding: '12px 2px 14px', fontSize: 'clamp(14px,4.08vw,16px)', fontWeight: 440, '&::after': { inset: 0 }, '& > small': { fontSize: typeSize.labelSmall, color: role('primary'), fontWeight: 620 } },
    '& > button[aria-pressed=true]': { color: role('on-surface') },
    '& > button[aria-pressed=false] > small': { position: 'absolute', width: 1, overflow: 'hidden', opacity: 0 },
    '&:not(:lang(zh))': { gap: 3, '& > button': { paddingInline: 0, gap: 2, fontSize: 'clamp(12px,3.4vw,15px)' } },
    '& > span': { zIndex: 1 },
  },
}))
const TabIndicator = styled('span')({
  position: 'absolute',
  bottom: 1,
  left: 0,
  height: 3,
  borderRadius: corner.joint,
  background: role('primary'),
  pointerEvents: 'none',
  willChange: 'transform, width',
})
const Sort = styled(Button)({ height: 40, padding: '0 9px', gap: 6, fontSize: typeSize.captionSmall, fontWeight: 400, '--text-fg': role('on-surface-variant'), '& > .MuiButton-startIcon > svg': { width: 18, height: 18 } })
const Hidden = styled('h1')({ '&&': visuallyHidden })
const ORDERS: FavoriteOrder[] = ['recent', 'oldest', 'book']

export interface HeaderProps {
  concealed: boolean
  onConceal(): void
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
  pager?: PagerState
  /** 正在选多条时，选了几条、其中几条现在看不见 */
  picking: { count: number; hidden: number; every: boolean; onAll(): void; onExit(): void } | null
}
export function Header({ concealed, onConceal, all, found, shown, filter, samples, layout, chosen, columns, onColumns, onKind, onOrder, pager, picking }: HeaderProps) {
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
  const field = (
    <Search
      testId={ids.favorites.search}
      label={t('search')}
      placeholder={t('searchHint')}
      clearLabel={t('common:action.clear')}
      value={filter.query}
      onChange={(query) => favorites.filter({ query })}
      inputRef={input}
      {...(searching ? { onEscape: endSearch, startAdornment: <IconButton testId={ids.favorites.searchClose} icon="back" label={t('searchEnd')} onClick={endSearch} /> } : {})}
    />
  )
  const openSearch = <IconButton ref={opener} testId={ids.favorites.searchOpen} icon="search" iconSize={22} label={t('search')} onClick={() => setOpened(true)} />
  const source = <Source all={all} filter={filter} count={shown.length} brief={phone && picking !== null} />
  const order = t(`order.${filter.order}`)
  const display = useMenu()
  const counts = useMemo(() => {
    const result = { all: found.length, word: 0, sentence: 0, grammar: 0 }
    for (const item of found) result[item.kind]++
    return result
  }, [found])
  const every = picking?.every
  const kindsRef = useRef<HTMLDivElement>(null)
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const root = kindsRef.current
    if (!phone || !root) return
    const update = () => {
      const button = root.querySelector<HTMLElement>(`[data-id="${filter.kind}"]`)
      if (!button) return
      const left = button.offsetLeft
      const right = left + button.offsetWidth
      if (left < root.scrollLeft) root.scrollLeft = left
      if (right > root.scrollLeft + root.clientWidth) root.scrollLeft = right - root.clientWidth
      setBar({ left: left + 2, width: Math.max(12, button.offsetWidth - 4) })
    }
    const observer = new ResizeObserver(update)
    observer.observe(root)
    for (const button of root.querySelectorAll('button')) observer.observe(button)
    return () => observer.disconnect()
  }, [phone, filter.kind])
  const measureBar = () => {
    const root = kindsRef.current
    if (!phone || !root) {
      setBar(null)
      return
    }
    const curBtn = root.querySelector<HTMLElement>(`[data-id="${filter.kind}"]`)
    if (!curBtn) return
    const curLeft = curBtn.offsetLeft + 2
    const curWidth = Math.max(12, curBtn.offsetWidth - 4)
    const targetKind = pager?.neighbor
    const t = Math.min(1, Math.abs(pager?.progress ?? 0))
    if (targetKind && t > 0) {
      const nextBtn = root.querySelector<HTMLElement>(`[data-id="${targetKind}"]`)
      if (nextBtn) {
        const nextLeft = nextBtn.offsetLeft + 2
        const nextWidth = Math.max(12, nextBtn.offsetWidth - 4)
        setBar({ left: curLeft + (nextLeft - curLeft) * t, width: curWidth + (nextWidth - curWidth) * t })
        return
      }
    }
    setBar({ left: curLeft, width: curWidth })
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 随分类、条数与跟手进度同步插值指示线
  useLayoutEffect(measureBar, [phone, filter.kind, found.length, pager?.neighbor, pager?.progress])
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
            {field}
          </>
        ) : (
          <>
            <h1>{t('title')}</h1>
            {source}
            <i />
            {phone ? openSearch : field}
            <IconButton className="horizontal" testId={ids.favorites.more} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={more.open} />
            {phone ? (
              <IconButton testId={ids.favorites.add} icon="plus" label={t('add')} onClick={add} />
            ) : (
              <Button testId={ids.favorites.add} variant="filled" icon="plus" aria-label={t('add')} onClick={add}>
                {t('addShort')}
              </Button>
            )}
          </>
        )}
      </Top>
      {picking && searching && <SearchRow>{field}</SearchRow>}
      <Tools>
        <Kinds ref={kindsRef} data-slider={phone && bar ? '' : undefined} data-testid={ids.favorites.kinds} role="group" aria-label={t('kinds')}>
          {(['all', ...favoriteKinds] as const).map((kind) => {
            const p = Math.min(1, Math.abs(pager?.progress ?? 0))
            const blend = phone && pager?.neighbor && p > 0 ? (kind === filter.kind ? Math.round((1 - p) * 100) : kind === pager.neighbor ? Math.round(p * 100) : null) : null
            return (
              <Pressable key={kind} data-testid={ids.favorites.kind} data-id={kind} aria-pressed={filter.kind === kind} style={blend !== null ? { color: `color-mix(in srgb, ${role('primary')} ${blend}%, ${role('on-surface-variant')})` } : undefined} onClick={() => onKind(kind)}>
                {t(`common:kind.${kind}`)}
                <small>{counts[kind]}</small>
              </Pressable>
            )
          })}
          {phone && bar && (
            <TabIndicator
              data-testid={ids.favorites.tabIndicator}
              style={{
                width: `${bar.width}px`,
                transform: `translate3d(${bar.left}px, 0, 0)`,
                transition: pager?.dragging || !pager?.durationMs ? 'none' : `transform ${pager.durationMs}ms cubic-bezier(.22,1,.36,1), width ${pager.durationMs}ms cubic-bezier(.22,1,.36,1)`,
              }}
            />
          )}
        </Kinds>
        <i />
        {!picking && (
          <>
            {!phone && (
              <Sort testId={ids.favorites.sort} icon="sort" aria-label={t('order.label', { name: order })} aria-haspopup="menu" onClick={sort.open}>
                {order}
              </Sort>
            )}
            {<IconButton className="eye" testId={ids.favorites.conceal} icon={concealed ? 'eyeOff' : 'eye'} pressed={concealed} iconSize={22} label={t(concealed ? 'unmask' : 'conceal')} onClick={onConceal} />}
            <IconButton testId={ids.favorites.display} icon={phone ? 'gear' : 'twoColumns'} iconSize={20} label={t(phone ? 'display.settingsTitle' : 'display.title')} aria-haspopup="dialog" aria-expanded={display.place !== null} onClick={display.open} />
          </>
        )}
      </Tools>
      <DisplaySettings control={display} layout={layout} chosen={chosen} columns={columns} order={filter.order} onColumns={onColumns} onOrder={onOrder} />
      {!phone && <ActionMenu control={sort} label={t('order.title')} groups={[ORDERS.map((o) => ({ testId: ids.favorites.order, id: o, label: t(`order.${o}`), checked: filter.order === o, onSelect: () => onOrder(o) }))]} />}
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
