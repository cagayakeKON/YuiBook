import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { favoriteKinds } from '@yuibook/shared'
import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigationType, useSearchParams } from 'react-router'
import {
  allFavorites,
  allTags,
  type Book,
  brief,
  type FavoriteView,
  faceOf,
  filterFavorites,
  setSettings,
  useCurrentBook,
  useData,
  useSettings,
} from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog, manageTagsDialog, tagDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { ellipsis, fadeBelow, radius, role, typeSize } from '../../theme/index.ts'
import {
  ActionMenu,
  BookText,
  Button,
  FootNote,
  IconButton,
  type MenuControl,
  Nothing,
  Page,
  Panel,
  Pick,
  type Point,
  SearchField,
  Segmented,
  useBackLayer,
  useKeepScroll,
  useMenu,
  usePageColors,
  useToastLift,
} from '../../ui/index.ts'
import { LookupView, lookup, lookupScroll, ResultPlace, useAsk, useLookup, useOpenResult, useShownResult } from '../lookup/index.ts'
import { useFavoriteActions, usePlayingList } from './actions.ts'
import { EmptyFavorites } from './EmptyFavorites.tsx'
import { FavoriteList } from './FavoriteList.tsx'
import { PickBar, PickHead } from './PickBar.tsx'
import { favorites, type HeldRow, useFavorites } from './store.ts'

/** 宽屏左边列表、右边详情；窄的时候先列表后详情 */
const Split = styled('div')({ display: 'flex', height: '100%' })
const ListPage = styled(Page)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  '&[data-split]': { flex: 'none', width: 'min(55%, calc(100% - 418px))', '& > .page-inner': { paddingRight: 20 } },
  [theme.breakpoints.up('lg')]: { '&[data-split]': { width: 'clamp(500px,54%,900px)' } },
  '&[data-picking]': {
    scrollPaddingBlock: '72px calc(170px + var(--bar-space,0px))',
    '& > .page-inner': { display: 'flex', flexDirection: 'column', gap: 14, '& > *': { flexShrink: 0 } },
  },
}))
const Detail = styled(Panel)({
  flex: 1,
  minWidth: 0,
  height: 'auto',
  margin: '12px 12px 12px 0',
  borderRadius: radius.outer,
  '--title-inset': '20px',
  '--card-radius': `${radius.inner}px`,
  '--action-pad': '18px',
  '--columns-pad': '20px',
})
const Head = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 60,
  '& > h1': { ...theme.typography.h1, flex: 1, ...ellipsis },
  [theme.containerQueries('page').down(390)]: { gap: 0, '& > h1': { fontSize: typeSize.title }, '& > button': { width: 44 } },
}))
const DetailBody = styled('div')({ padding: '8px 8px 64px' })
/** 选多条时右边列出选了哪些。选了几条，左边最上面写着 */
const Picked = styled('ul')({
  padding: '12px 20px',
  '& > li': {
    padding: '12px 0',
    overflowWrap: 'anywhere',
    '& > b': { display: 'block', fontSize: typeSize.subtitle, lineHeight: '28px', fontWeight: 600 },
    '& > span': { fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant') },
  },
  '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` },
})
/** 往下翻时筛选留在上面；手机上只留种类那一行 */
const Filters = styled('div')(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 4,
  margin: '0 -12px',
  padding: '10px 12px',
  background: role('surface'),
  '&::after': fadeBelow(role('surface')),
  '& > .search': { display: 'flex', gap: 6, alignItems: 'center' },
  '& > .search > :first-child': { flex: 1, minWidth: 0 },
  '& > .search > :nth-child(2)': { flex: 'none', maxWidth: '35%' },
  '& > .MuiToggleButtonGroup-root': { display: 'flex', marginTop: 12 },
  [theme.breakpoints.down('sm')]: { top: -66 },
}))

function RowMenu({ v, control }: { v: FavoriteView | null; control: MenuControl }) {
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
      groups={[
        [
          v.kind === 'sentence' && place && s
            ? {
                testId: ids.favorites.menuEdit,
                icon: 'edit',
                label: t('menu.editSentence'),
                onSelect: () => editSentenceDialog.open({ bookId: place.book.id, sentenceId: s.id }),
              }
            : {
                testId: ids.favorites.menuEdit,
                icon: 'edit',
                label: t('menu.edit'),
                onSelect: () => editFavoriteDialog.open({ draft: v.record }),
              },
          { testId: ids.favorites.menuTag, icon: 'tag', label: t('menu.tag'), onSelect: () => tagDialog.open({ ids: [v.id] }) },
          { testId: ids.favorites.menuCopy, icon: 'copy', label: t('menu.copy'), onSelect: () => void copyOne(v) },
          place &&
            s && {
              testId: ids.favorites.menuGoTo,
              icon: 'book',
              label: t('menu.goToBook'),
              onSelect: () => go(paths.read(place.book.id), { state: { sentenceId: s.id } }),
            },
        ],
        [{ testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => favorites.startPicking(v.id) }],
        [{ testId: ids.favorites.menuRemove, icon: 'delete', label: t('menu.remove'), danger: true, onSelect: () => remove(v) }],
      ]}
    />
  )
}

function Toolbar({ all, shown }: { all: FavoriteView[]; shown: FavoriteView[] }) {
  const { t } = useTranslation(['favorites', 'common'])
  const { filter } = useFavorites()
  const compact = useSettings((s) => s.compactFavorites)
  const tags = useData((s) => s.records.tags)
  const menu = useMenu()
  const { playAll, copyTable } = useFavoriteActions()
  const playingList = usePlayingList(shown)
  const books = useMemo(() => [...new Set(all.map((v) => v.book).filter((b): b is Book => b !== null))], [all])
  const tagList = useMemo(() => [...tags.values()].sort((a, b) => a.order - b.order), [tags])
  const apps = useMemo(() => [...new Set(all.flatMap((v) => v.record.by ?? []))], [all])
  const only = filter.bookId ? `book:${filter.bookId}` : filter.tagId ? `tag:${filter.tagId}` : filter.by ? `by:${filter.by}` : 'all'
  const narrow = useMediaQuery('(max-width: 440px)')
  const tiny = useMediaQuery('(max-width: 360px)')
  const filterBy = (
    <Pick
      testId={ids.favorites.filter}
      label={t('filter')}
      value={only}
      onChange={(v) => {
        const [from, id = ''] = v.split(/:(.*)/)
        favorites.filter({ bookId: from === 'book' ? id : '', tagId: from === 'tag' ? id : '', by: from === 'by' ? id : '' })
      }}
      groups={[
        { options: [{ value: 'all', label: t('all') }] },
        ...(books.length ? [{ label: t('books'), options: books.map((b) => ({ value: `book:${b.id}`, label: b.title })) }] : []),
        ...(tagList.length ? [{ label: t('tags'), options: tagList.map((x) => ({ value: `tag:${x.id}`, label: x.name })) }] : []),
        ...(apps.length ? [{ label: t('apps'), options: apps.map((by) => ({ value: `by:${by}`, label: t('fromApp', { by }) })) }] : []),
      ]}
    />
  )
  const sorted = (order: 'recent' | 'book') => (filter.order === order ? { icon: 'check' as const } : {})
  const matches = useMemo(() => filterFavorites(all, { ...filter, kind: 'all' }), [all, filter])
  const kinds = (['all', ...favoriteKinds] as const).map((kind) => {
    const count = kind === 'all' ? matches.length : matches.filter((v) => v.kind === kind).length
    return { value: kind, label: t(`common:kind.${kind}`), count }
  })
  return (
    <>
      <Head>
        <h1>{t('title')}</h1>
        {!narrow && filterBy}
        <IconButton
          testId={ids.favorites.density}
          icon={compact ? 'standardList' : 'compactList'}
          label={t(compact ? 'standard' : 'compact')}
          onClick={() => setSettings({ compactFavorites: !compact })}
        />
        <IconButton
          testId={ids.favorites.playAll}
          icon={playingList ? 'pause' : 'play'}
          tone="tonal"
          label={playingList ? t('pauseAll') : t('playAll')}
          disabled={!shown.length}
          onClick={() => playAll(shown)}
        />
        <IconButton testId={ids.favorites.more} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
        <IconButton
          testId={ids.favorites.add}
          icon="plus"
          label={t('add')}
          onClick={() =>
            editFavoriteDialog.open({
              ...(filter.kind === 'all' ? {} : { kind: filter.kind }),
              tags: filter.tagId ? [filter.tagId] : [],
              onSaved() {
                // 新加的一定要看得见
                favorites.filter({ query: '', bookId: '', by: '', kind: 'all' })
              },
            })
          }
        />
        <ActionMenu
          control={menu}
          label={t('common:action.more')}
          groups={[
            [
              { testId: ids.favorites.menuSelect, icon: 'select', label: t('menu.select'), onSelect: () => favorites.startPicking() },
              { testId: ids.favorites.menuCopyAll, icon: 'copy', label: t('menu.copyAll'), onSelect: () => shown.length > 0 && void copyTable(shown) },
              { testId: ids.favorites.menuTags, icon: 'tag', label: t('menu.manageTags'), onSelect: () => manageTagsDialog.open(null) },
            ],
            [
              { testId: ids.favorites.menuRecent, ...sorted('recent'), label: t('menu.recent'), onSelect: () => favorites.filter({ order: 'recent' }) },
              { testId: ids.favorites.menuBook, ...sorted('book'), label: t('menu.book'), onSelect: () => favorites.filter({ order: 'book' }) },
            ],
          ]}
        />
      </Head>
      <Filters>
        <div className="search">
          <SearchField
            testId={ids.favorites.search}
            label={t('search')}
            placeholder={t(tiny ? 'searchShort' : 'searchHint')}
            clearLabel={t('common:action.clear')}
            value={filter.query}
            onChange={(query) => favorites.filter({ query })}
          />
          {narrow && filterBy}
        </div>
        <Segmented testId={ids.favorites.kind} label={t('kinds')} value={filter.kind} onChange={(kind) => favorites.filter({ kind })} options={kinds} />
      </Filters>
    </>
  )
}

/** 列表里那一条的「详情」按钮 */
const rowOf = (id: string) => document.querySelector<HTMLElement>(`main [data-key="${CSS.escape(id)}"]`)

const heldAt = (id: string): HeldRow | null => {
  const row = rowOf(id)
  return row && { id, top: row.getBoundingClientRect().top }
}
/** 把这一行放回原来的高度。屏幕外的行进来以后高度才是真的，过一帧再对一次 */
function putBack(scroller: HTMLElement | null, was: HeldRow) {
  const settle = () => {
    const row = rowOf(was.id)
    if (row && scroller) scroller.scrollTop += row.getBoundingClientRect().top - was.top
  }
  settle()
  requestAnimationFrame(settle)
}

export function FavoritesPage() {
  const { t } = useTranslation(['favorites', 'common'])
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const { filter, picked } = useFavorites()
  const [selected, select] = useState<string | null>(null)
  // 打开、关掉右边的详情时列表会重新排版。记住那一行在屏幕上的高度，排好以后还停在那里
  const scroller = useRef<HTMLElement | null>(null)
  const held = useRef<HeldRow | null>(null)
  const holdRow = useCallback((id: string) => {
    held.current = heldAt(id)
  }, [])
  const close = useCallback(() => {
    if (selected) {
      holdRow(selected)
      requestAnimationFrame(() => rowOf(selected)?.focus({ preventScroll: true }))
    }
    select(null)
  }, [selected, holdRow])
  const [params, setParams] = useSearchParams()
  const ask = useAsk()
  const open = useOpenResult()
  const book = useCurrentBook()
  const keepScroll = useKeepScroll('favorites')
  const keep = useCallback(
    (el: HTMLElement | null) => {
      scroller.current = el
      return keepScroll(el)
    },
    [keepScroll],
  )
  // 从详情的画面退回来，那一行还在原来的高度，焦点也在它上面
  const returned = useNavigationType() === 'POP'
  useLayoutEffect(() => {
    const row = favorites.takeOpened()
    if (!returned || !row) return
    putBack(scroller.current, row)
    rowOf(row.id)?.focus({ preventScroll: true })
  }, [returned])
  const menu = useMenu()
  const [target, setTarget] = useState<FavoriteView | null>(null)
  const { remove, clearSamples } = useFavoriteActions()

  const all = useMemo(() => allFavorites({ library, records }), [library, records])
  const only = params.get('book')
  useLayoutEffect(() => {
    if (!only) return
    favorites.onlyBook(only)
    setParams({}, { replace: true })
  }, [only, setParams])
  // 筛选的书没有收藏了、标签删掉了，就当作没有筛选
  const real = useMemo(
    () => ({
      ...filter,
      bookId: all.some((v) => v.book?.id === filter.bookId) ? filter.bookId : '',
      tagId: allTags(records).some((x) => x.id === filter.tagId) ? filter.tagId : '',
      by: all.some((v) => v.record.by === filter.by) ? filter.by : '',
    }),
    [filter, all, records],
  )
  const shown = useMemo(() => filterFavorites(all, real), [all, real])
  const chosen = useMemo(() => shown.filter((v) => picked?.has(v.id)), [shown, picked])
  const wide = useMediaQuery((theme) => theme.breakpoints.up('md'))
  const current = wide && !picked && shown.some((v) => v.id === selected) ? selected : null
  const split = wide && (!!current || picked !== null)
  useLayoutEffect(() => {
    if (selected && !current) select(null)
  }, [selected, current])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 栏数变了才要对位置
  useLayoutEffect(() => {
    const was = held.current
    held.current = null
    if (was) putBack(scroller.current, was)
  }, [split])
  useBackLayer(!!current, close)
  const showing = useLookup((s) => s.status !== 'home')
  const result = useShownResult()
  const worn = (split && result?.place?.book) || book
  usePageColors(worn && faceOf(worn).look)

  const picking = picked !== null
  useBackLayer(picking, favorites.stopPicking)
  useToastLift(picking)
  useEffect(() => favorites.stopPicking, [])
  useEffect(() => {
    if (!picking) return
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog]')) favorites.stopPicking()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [picking])

  const onOpen = useCallback(
    (v: FavoriteView, e: MouseEvent) => {
      if (useFavorites.getState().picked)
        favorites.pick(
          v.id,
          shown.map((x) => x.id),
          e.shiftKey,
        )
      else if (wide) {
        holdRow(v.id)
        lookup.show({ type: 'favorite', id: v.id })
        select(v.id)
      } else {
        favorites.opened(heldAt(v.id))
        open({ type: 'favorite', id: v.id })
      }
    },
    [shown, wide, open, holdRow],
  )
  const { openAt } = menu
  const onMenu = useCallback(
    (v: FavoriteView, place: Point) => {
      setTarget(v)
      openAt(place)
    },
    [openAt],
  )
  const samples = all.filter((v) => v.record.sample).length
  // 没有筛选时，种类那一排已经写着条数，不再说一遍
  const narrowed = !!(real.query.trim() || real.bookId || real.tagId || real.by || real.mine)
  const tag = allTags(records).find((x) => x.id === real.tagId)
  const reset = () => favorites.filter({ query: '', bookId: '', by: '', tagId: '', mine: false, kind: 'all' })
  const none = (
    <Nothing data-testid={ids.favorites.none}>
      <p>
        {real.query.trim()
          ? t('notFound', { query: real.query.trim() })
          : real.mine
            ? t('nothingMine')
            : tag
              ? t(`none.tag.${real.kind}`, { tag: tag.name })
              : real.bookId
                ? t(`none.book.${real.kind}`)
                : t(`none.any.${real.kind}`)}
      </p>
      <p>{t('searchScope')}</p>
      <Button testId={ids.favorites.reset} variant="tonal" onClick={reset}>
        {t('reset')}
      </Button>
      <Button
        testId={ids.favorites.write}
        onClick={() =>
          editFavoriteDialog.open({
            text: real.query.trim(),
            onSaved() {
              reset()
            },
          })
        }
      >
        {t('empty.add')}
      </Button>
      {real.query.trim() && (
        <Button testId={ids.favorites.lookUp} icon="ask" onClick={() => ask(real.query)}>
          {t('common:action.lookUp')}
        </Button>
      )}
    </Nothing>
  )
  if (!all.length)
    return (
      <Page testId={ids.favorites.page} state="empty">
        <EmptyFavorites book={book} />
      </Page>
    )
  return (
    <Split>
      <ListPage testId={ids.favorites.page} scrollRef={keep} data-split={split ? '' : undefined} data-picking={picking ? '' : undefined}>
        {picking ? (
          <PickHead shown={shown} picked={chosen} />
        ) : (
          <>
            <Toolbar all={all} shown={shown} />
            {(narrowed || samples > 0) && (
              <FootNote sx={{ display: 'flex', columnGap: 1, flexWrap: 'wrap', alignItems: 'center', minHeight: 44 }}>
                {narrowed && <span data-testid={ids.favorites.scope}>{t('scope', { count: shown.length, total: all.length })}</span>}
                {!narrowed && <span>{t('samples', { count: samples })}</span>}
                {(samples > 0 || filter.mine) && (
                  <Button testId={ids.favorites.mine} onClick={() => favorites.filter({ mine: !filter.mine })}>
                    {filter.mine ? t('showAll') : t('mine')}
                  </Button>
                )}
              </FootNote>
            )}
          </>
        )}
        <FavoriteList
          list={shown}
          current={picking ? null : current}
          picked={picked}
          onOpen={onOpen}
          onMenu={onMenu}
          onRemove={remove}
          none={split ? null : none}
        />
        {samples > 0 && !picking && !filter.mine && (
          <FootNote sx={{ mt: 6, pb: 16, '& > button': { scrollMarginBottom: 'calc(var(--toast-base, 84px) + 72px + env(safe-area-inset-bottom, 0px))' } }}>
            <Button testId={ids.favorites.clearSamples} onClick={clearSamples}>
              {t('clearSamples', { count: samples })}
            </Button>
          </FootNote>
        )}
        {picking && <PickBar picked={chosen} />}
        <RowMenu v={target} control={menu} />
      </ListPage>
      {split && (
        <ResultPlace value="here">
          <Detail testId={ids.favorites.detail} label={t('detail')} scrollRef={lookupScroll}>
            <DetailBody>
              {picking ? (
                <Picked aria-label={t('pick.count', { count: chosen.length })}>
                  {chosen.slice(0, 40).map((v) => (
                    <li key={v.id}>
                      <BookText as="b" lang={v.lang}>
                        {v.text}
                      </BookText>
                      <span>{brief(v.meaning)}</span>
                    </li>
                  ))}
                  {chosen.length > 40 && <li>…</li>}
                </Picked>
              ) : !shown.length ? (
                none
              ) : (
                showing && <LookupView r={result} place="pane" book={book} onClose={close} />
              )}
            </DetailBody>
          </Detail>
        </ResultPlace>
      )}
    </Split>
  )
}
