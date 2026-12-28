import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigationType, useSearchParams } from 'react-router'
import {
  chosenColumns,
  type FavoriteColumns,
  type FavoriteFilter,
  type FavoriteOrder,
  type FavoriteView,
  faceOf,
  setFavoriteColumns,
  setSettings,
  useCurrentBook,
  useFavoriteColumns,
  useFavoriteDisplay,
} from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, PHONE_TABS_SPACE, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP } from '../../theme/index.ts'
import { Page, type Point, toast, useBackLayer, useMenu, usePageColors, useToastLift, useTurnPage, useWidth } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { BESIDE, shownColumns } from './columns.ts'
import { Detail } from './Detail.tsx'
import { EmptyFavorites } from './EmptyFavorites.tsx'
import { FocusReview } from './FocusReview.tsx'
import { Grid } from './Grid.tsx'
import { Header } from './Header.tsx'
import { KeepPlace, useKeepOnResize } from './KeepPlace.tsx'
import { phonePaper } from './look.ts'
import { NothingFound } from './NothingFound.tsx'
import { PickBar } from './PickBar.tsx'
import { backTo, focusOf, primePreview, reveal, spotOf } from './place.ts'
import { ReviewScope } from './Review.tsx'
import { RowMenu } from './RowMenu.tsx'
import { Narrowed } from './Source.tsx'
import { favorites, useFavorites } from './store.ts'
import { useList } from './useList.ts'
import { PAGER_KINDS, usePager } from './usePager.ts'

/** 标题和工具一直在上面，只有下面的纸滚动。--bar-space 由外壳给：下面有播放条时让出来 */
const Root = styled('main')(({ theme }) => ({
  ...(theme.typography.body1 as object),
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  height: 'calc(100% - var(--bar-space,0px))',
  overflow: 'hidden',
  padding: `${SAFE_TOP} calc(20px + ${SAFE_RIGHT}) 0 calc(13px + ${SAFE_LEFT})`,
  background: role('surface'),
  color: role('on-surface'),
  [theme.breakpoints.up('lg')]: { padding: `${SAFE_TOP} calc(28px + ${SAFE_RIGHT}) 0 8px` },
  [theme.breakpoints.down('sm')]: {
    height: `calc(100% - ${PHONE_TABS_SPACE} - var(--bar-space,0px))`,
    ...phonePaper(249),
    '& > div:first-child': {
      background: 'var(--phone-header, transparent)',
      margin: `calc(0px - ${SAFE_TOP}) calc(-10px - ${SAFE_RIGHT}) 0 calc(-10px - ${SAFE_LEFT})`,
      padding: `${SAFE_TOP} calc(10px + ${SAFE_RIGHT}) 0 calc(10px + ${SAFE_LEFT})`,
    },
    '--inset': 'clamp(6px, 2.7vw, 14px)',
    padding: `${SAFE_TOP} calc(10px + ${SAFE_RIGHT}) 0 calc(10px + ${SAFE_LEFT})`,
  },
  // 详情占满画面时，列表还在下面，位置、栏数、写着的字都不动，只是看不见、也点不到
  '& > [inert], & > .body > [inert]': { visibility: 'hidden' },
}))
/** 还没有收藏时。手机上和有收藏时是同一张底 */
const EmptyPage = styled(Page)(({ theme }) => ({ [theme.breakpoints.down('sm')]: { ...phonePaper(249), '--gutter': 'calc(10px + clamp(6px, 2.7vw, 14px))' } }))
const Body = styled('div')({ flex: 1, minHeight: 0, display: 'flex' })
/** 从头到尾一张纸。最下面淡出去，看得出后面还有 */
const Paper = styled('div')(({ theme }) => ({
  position: 'relative',
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  borderRadius: `${corner.panel}px ${corner.panel}px 0 0`,
  background: role('paper'),
  '&::after': {
    content: '""',
    position: 'absolute',
    inset: 'auto 12px 0 0',
    height: 18,
    pointerEvents: 'none',
    background: `linear-gradient(transparent, ${role('paper')})`,
  },
  [theme.breakpoints.down('sm')]: {
    background: 'transparent',
    borderRadius: 0,
    touchAction: 'pan-y pinch-zoom',
    '&::after': { display: 'none' },
  },
}))
const PagerTrack = styled('div')({
  position: 'relative',
  height: '100%',
  width: '100%',
  touchAction: 'pan-y pinch-zoom',
  willChange: 'transform',
})
const Scroller = styled('div')(({ theme }) => ({
  height: '100%',
  padding: '2px 19px 23px',
  overflow: 'hidden auto',
  scrollPaddingBlock: '8px 24px',
  scrollbarWidth: 'thin',
  scrollbarColor: `${role('outline-variant')} transparent`,
  [theme.breakpoints.down('sm')]: {
    padding: '0 0 28px',
    scrollbarWidth: 'none',
    overflowAnchor: 'none',
    touchAction: 'pan-y pinch-zoom',
  },
}))
const PreviewPane = styled('div')(({ theme }) => ({
  position: 'absolute',
  inset: 0,
  height: '100%',
  width: '100%',
  padding: '2px 19px 23px',
  overflow: 'hidden',
  pointerEvents: 'none',
  [theme.breakpoints.down('sm')]: {
    padding: '0 0 28px',
  },
}))
const noop = () => undefined

export function FavoritesPage() {
  const { t } = useTranslation('favorites')
  const { all, filter, found, shown, keys, picked, chosen, pick, samples } = useList()
  const book = useCurrentBook()
  usePageColors(book && faceOf(book).look)

  // 从菜单、书架里点“只看这本书的”来的
  const [params, setParams] = useSearchParams()
  const only = params.get('book')
  useLayoutEffect(() => {
    if (!only) return
    favorites.onlyBook(only)
    setParams({}, { replace: true })
  }, [only, setParams])

  // 正在看的那一条。从书里退回来还开着，另外点进来的不开
  const returned = useNavigationType() === 'POP'
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在刚进来时看一次
  useLayoutEffect(() => {
    if (!returned) favorites.show(null)
  }, [])
  const open = useFavorites((s) => s.open)
  const layout = useMediaQuery((theme) => theme.breakpoints.down('sm')) ? 'phone' : 'wide'
  const display = useFavoriteDisplay((state) => state[layout])
  const [override, setOverride] = useState<boolean | null>(null)
  const previousMeaning = useRef(display.meaning)
  useLayoutEffect(() => {
    if (previousMeaning.current !== display.meaning) setOverride(null)
    previousMeaning.current = display.meaning
  }, [display.meaning])
  const concealed = override === false || (override === null && !display.meaning)
  const rowDisplay = useMemo(() => (override === true ? { ...display, meaning: true } : display), [display, override])
  const picking = picked !== null
  const reviewing = display.meaning && concealed && !picking
  const reading = picking ? null : (shown.find((v) => v.id === open) ?? all.find((v) => v.id === open) ?? null)
  const beside = useMediaQuery(BESIDE)
  const full = reading !== null && !beside
  const close = useCallback(() => favorites.show(null), [])
  // 点开一条，详情从右边进来；从占满画面的详情退回来，列表从左边回来
  const page = useRef<HTMLElement>(null)
  const covered = useRef(full)
  useTurnPage(reading ? 'detail' : 'list', reading ? 1 : 0, () => {
    const [head, body] = page.current?.children ?? []
    return reading ? [body?.lastElementChild] : covered.current ? [head, body?.firstElementChild] : []
  })
  useLayoutEffect(() => {
    covered.current = full
  }, [full])
  useBackLayer(reading !== null, close)

  const wanted = chosenColumns(
    useFavoriteColumns((s) => s.choice),
    layout,
  )
  const [measure, room] = useWidth()
  const columns = shownColumns(wanted, layout, room, reading !== null && beside)

  const paper = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const refocus = useRef(false)
  const last = useFavorites((s) => s.last)
  const anchor = reading?.id ?? (picking ? last : null)
  useKeepOnResize(scroller, anchor, all.length > 0)

  // 每一种各记各的位置。换了找的字、来源、先后，从头看起
  const narrow = [filter.query, filter.bookId, filter.tagId, filter.from, filter.by, filter.mine, filter.order].join('\n')
  const seen = useRef<{ narrow: string } | null>(null)
  useLayoutEffect(() => {
    const before = seen.current
    seen.current = { narrow }
    backTo(scroller.current, before && before.narrow !== narrow ? [] : favorites.spotOf(filter.kind))
  }, [filter.kind, narrow])
  const kind = useRef(filter.kind)
  kind.current = filter.kind
  useLayoutEffect(() => () => favorites.keepSpot(kind.current, spotOf(scroller.current)), [])
  const commitKind = useCallback((next: FavoriteFilter['kind']) => {
    if (next === kind.current) return
    favorites.keepSpot(kind.current, spotOf(scroller.current))
    favorites.kind(next)
  }, [])
  const pager = usePager({
    pages: PAGER_KINDS,
    enabled: layout === 'phone' && !picking && !full,
    kind: filter.kind,
    container: paper,
    onCommit: commitKind,
  })
  const onKind = (next: FavoriteFilter['kind']) => {
    if (layout === 'phone' && !picking && !full) pager.goToKind(next)
    else commitKind(next)
  }
  const onOrder = (favoriteOrder: FavoriteOrder) => {
    favorites.forgetSpots()
    setSettings({ favoriteOrder })
  }

  // 按需计算相邻预览页内容，拖拽或切换动画期间露出真实列表，静止时不渲染
  const neighborKind = pager.state.neighbor
  const neighborShown = useMemo(() => {
    if (!neighborKind) return null
    return neighborKind === 'all' ? found : found.filter((v) => v.kind === neighborKind)
  }, [neighborKind, found])

  const preview = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (neighborKind) return primePreview(preview.current, favorites.spotOf(neighborKind))
    return undefined
  }, [neighborKind])

  // 换了筛选以后不在里面的，不接着看；它自己改了、取消了标签，还开着
  const view = `${filter.kind}\n${narrow}`
  const seenView = useRef(view)
  useLayoutEffect(() => {
    if (seenView.current === view) return
    seenView.current = view
    if (open && !keys.includes(open)) close()
  }, [view, open, keys, close])
  const gone = open !== null && !picking && !reading
  useLayoutEffect(() => {
    if (gone) close()
  }, [gone, close])

  const fresh = useFavorites((s) => s.fresh)
  useLayoutEffect(() => {
    if (!fresh || !keys.includes(fresh)) return
    reveal(scroller.current, fresh)
    favorites.shown()
  }, [fresh, keys])
  const at = reading ? keys.indexOf(reading.id) : -1
  const onStep = (by: 1 | -1) => {
    const next = keys[at + by]
    if (!next) return
    favorites.show(next)
    reveal(scroller.current, next)
  }

  const startPicking = useCallback((v?: FavoriteView) => {
    refocus.current = true
    favorites.startPicking(v?.id)
  }, [])
  const stopPicking = useCallback(() => {
    refocus.current = true
    favorites.stopPicking()
  }, [])
  useBackLayer(picking, stopPicking)
  useToastLift(picking)
  useEffect(() => {
    const id = useFavorites.getState().last
    // 从一条的菜单开始选的：焦点还在正关上的菜单里，菜单没了就丢了，接到这一条上
    if (picking && id && !document.activeElement?.closest('main')) focusOf(id, scroller.current)?.focus({ preventScroll: true })
  }, [picking])
  useEffect(() => favorites.stopPicking, [])
  const leave = picking ? stopPicking : reading ? close : null
  useEffect(() => {
    if (!leave) return
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog],[role=menu]')) leave()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [leave])

  const onOpen = useCallback(
    (v: FavoriteView, e?: { shiftKey: boolean }) => {
      if (useFavorites.getState().picked) favorites.pick(v.id, keys, !!e?.shiftKey)
      else favorites.show(v.id)
    },
    [keys],
  )
  const onColumns = (n: FavoriteColumns) => {
    setFavoriteColumns(layout, n)
    if (shownColumns(n, layout, room, reading !== null && beside) < n)
      toast(t(reading && shownColumns(n, layout, room, false) === n ? 'columns.laterClose' : 'columns.laterWide', { count: n }))
  }
  const menu = useMenu()
  const { openAt } = menu
  const [target, setTarget] = useState<FavoriteView | null>(null)
  const onMenu = useCallback(
    (v: FavoriteView, place: Point) => {
      setTarget(v)
      openAt(place)
    },
    [openAt],
  )
  const { remove } = useFavoriteActions()
  if (!all.length)
    return (
      <EmptyPage testId={ids.favorites.page} state="empty">
        <EmptyFavorites book={book} />
      </EmptyPage>
    )
  const trackStyle =
    pager.state.offsetPx !== 0 || pager.state.durationMs > 0
      ? {
          transform: `translate3d(${pager.state.offsetPx}px, 0, 0)`,
          transition: pager.state.durationMs > 0 ? `transform ${pager.state.durationMs}ms cubic-bezier(.22, 1, .36, 1)` : 'none',
        }
      : undefined
  return (
    <Root ref={page} data-testid={ids.favorites.page} data-state="ready" data-picking={picking ? '' : undefined}>
      <div inert={full}>
        <Header
          all={all}
          found={found}
          shown={shown}
          filter={filter}
          samples={samples}
          concealed={concealed}
          onConceal={() => setOverride(concealed)}
          layout={layout}
          chosen={wanted}
          columns={columns}
          onColumns={onColumns}
          onKind={onKind}
          onOrder={onOrder}
          pager={pager.state}
          picking={
            picking
              ? { count: pick.count, hidden: pick.hidden, every: pick.every, onAll: () => favorites.pickAll(keys, !pick.every), onExit: stopPicking }
              : null
          }
        />
        <Narrowed filter={filter} />
        {!picking && <FocusReview shown={shown} all={all} showEntry={concealed} />}
      </div>
      <Body className="body" ref={measure}>
        <Paper ref={paper} inert={full} {...pager.handlers}>
          <ReviewScope active={concealed && !picking}>
            <PagerTrack data-pager-track="" data-review-tags={reviewing && display.tags ? '' : undefined} style={trackStyle}>
              <Scroller ref={scroller} data-scroller="">
                <KeepPlace
                  layout={[reading !== null, picking, layout, columns, JSON.stringify(rowDisplay)].join()}
                  anchor={anchor}
                  scroller={scroller}
                  refocus={refocus}
                >
                  {shown.length ? (
                    <Grid
                      list={shown}
                      columns={columns}
                      query={filter.query}
                      mixed={filter.kind === 'all'}
                      phone={layout === 'phone'}
                      display={rowDisplay}
                      current={reading?.id ?? null}
                      picked={picked}
                      onOpen={onOpen}
                      onMenu={onMenu}
                      onRemove={remove}
                    />
                  ) : (
                    <NothingFound filter={filter} others={found.length} />
                  )}
                </KeepPlace>
              </Scroller>
              {neighborKind && neighborShown && (
                <PreviewPane
                  ref={preview}
                  inert
                  aria-hidden="true"
                  data-scroller=""
                  data-preview={neighborKind}
                  style={{ transform: `translate3d(${pager.state.neighborSide * 100}%, 0, 0)` }}
                >
                  {neighborShown.length ? (
                    <Grid
                      list={neighborShown}
                      columns={columns}
                      query={filter.query}
                      mixed={neighborKind === 'all'}
                      phone={layout === 'phone'}
                      display={rowDisplay}
                      current={null}
                      picked={null}
                      onOpen={noop}
                      onMenu={noop}
                      onRemove={noop}
                    />
                  ) : (
                    <NothingFound filter={{ ...filter, kind: neighborKind }} others={found.length} />
                  )}
                </PreviewPane>
              )}
            </PagerTrack>
          </ReviewScope>
        </Paper>
        {reading && <Detail v={reading} phone={layout === 'phone'} list={shown} at={at} total={keys.length} full={full} onClose={close} onStep={onStep} />}
      </Body>
      {picking && <PickBar chosen={chosen} hidden={pick.hidden} onExit={stopPicking} />}
      <RowMenu v={target} control={menu} onOpen={onOpen} onSelect={startPicking} />
    </Root>
  )
}
