import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useNavigationType, useSearchParams } from 'react-router'
import { type FavoriteView, faceOf, useCurrentBook, useSettings } from '../../data/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { radius, SAFE_BOTTOM } from '../../theme/index.ts'
import { Page, Panel, type Point, useBackLayer, useKeepScroll, useMenu, usePageColors, useToastLift } from '../../ui/index.ts'
import { lookup, lookupScroll, ResultPlace, SavedView, useLookup, useOpenResult, useShownResult } from '../lookup/index.ts'
import { useFavoriteActions } from './actions.ts'
import { EmptyFavorites } from './EmptyFavorites.tsx'
import { FavoriteList } from './FavoriteList.tsx'
import { Narrowed } from './Filter.tsx'
import { Header } from './Header.tsx'
import { KeepPlace, useKeepOnResize } from './KeepPlace.tsx'
import { NothingFound } from './NothingFound.tsx'
import { PickBar } from './PickBar.tsx'
import { focusOf, putBack } from './place.ts'
import { RowMenu } from './RowMenu.tsx'
import { favorites, useFavorites } from './store.ts'
import { useList } from './useList.ts'

/**
 * 旁边开着详情时放不下一行，标题栏变成两行。列表要留在原来的高度，标题那一行就整个滚到上面去：
 * 标题栏下面多空出页边这么高，条目再少也滚得了这么多，不会只露出半个标题。edge 是页面上边的空。
 */
const titleAway = (edge: number) => ({ paddingRight: 20, minHeight: `calc(100% + ${52 + edge}px)`, '& > [data-stuck]': { marginBottom: edge } })
/** 宽屏左边列表、右边详情；窄的时候先列表后详情 */
const Split = styled('div')({ position: 'relative', display: 'flex', height: '100%' })
const ListPage = styled(Page)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  // 键盘走到的一条，不被上面的标题栏、下面的操作栏挡住
  scrollPaddingBlock: '76px calc(24px + var(--bar-space,0px))',
  [theme.breakpoints.down('sm')]: { scrollPaddingBottom: `calc(96px + ${SAFE_BOTTOM} + var(--bar-space,0px))` },
  '&[data-split]': { flex: 'none', width: 'min(55%, calc(100% - 418px))', '& > .page-inner': titleAway(24) },
  [theme.breakpoints.up('lg')]: { '&[data-split]': { width: 'clamp(500px,54%,900px)', '& > .page-inner': titleAway(28) } },
  // 选多条时操作栏浮在下面，最后一条要能翻到它上面来
  '&[data-picking]': {
    scrollPaddingBottom: 'calc(200px + var(--bar-space,0px))',
    '& > .page-inner': { paddingBottom: `calc(208px + ${SAFE_BOTTOM} + var(--bar-space,0px))` },
  },
}))
const Detail = styled(Panel)({ flex: 1, minWidth: 0, height: 'auto', margin: '12px 12px 12px 0', borderRadius: radius.outer })

/** 返回时先关详情，再离开。放在详情前面，看深了以后才会先退里面的 */
function BackLayer({ close }: { close(): void }) {
  useBackLayer(true, close)
  return null
}

export function FavoritesPage() {
  const { t } = useTranslation('favorites')
  const { all, filter, shown, sheets, keys, picked, chosen, samples } = useList()
  const compact = useSettings((s) => s.compactFavorites)
  const columns = useSettings((s) => s.favoriteColumns)
  const [selected, select] = useState<string | null>(null)
  // 打开、关掉右边的详情时列表会重新排版，那一条留在原来的高度，见 KeepPlace
  const scroller = useRef<HTMLElement | null>(null)
  const refocus = useRef(false)
  const close = useCallback(() => {
    refocus.current = true
    select(null)
  }, [])
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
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
  const wide = useMediaQuery((theme) => theme.breakpoints.up('md'))
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在刚回来时看一次
  useLayoutEffect(() => {
    const row = favorites.takeOpened()
    if (!returned || !row) return
    putBack(scroller.current, [row, ...row.near])
    // 整屏看着的时候转成了横屏：接着在旁边看，不重新打开
    if (wide && useLookup.getState().from === paths.favorites) {
      lookup.handOver(null)
      select(row.id)
    } else focusOf(row.id)?.focus({ preventScroll: true })
  }, [returned])

  const only = params.get('book')
  useLayoutEffect(() => {
    if (!only) return
    favorites.onlyBook(only)
    setParams({}, { replace: true })
  }, [only, setParams])

  const reading = !picked && shown.some((v) => v.id === selected) ? selected : null
  const current = wide ? reading : null
  useLayoutEffect(() => {
    if (selected && !reading) select(null)
  }, [selected, reading])
  // 转成竖屏放不下旁栏，正在看的换成整屏接着看，不关掉，也不重新查
  const lifted = !wide && reading
  useLayoutEffect(() => {
    if (!lifted) return
    favorites.opened(lifted, scroller.current)
    lookup.handOver(paths.favorites)
    void navigate(paths.lookup)
  }, [lifted, navigate])
  const last = useFavorites((s) => s.last)
  const picking = picked !== null
  const anchor = current ?? (picking ? last : null)
  useKeepOnResize(scroller, anchor, !lifted && all.length > 0)
  const showing = useLookup((s) => s.status !== 'home')
  const result = useShownResult()
  const worn = (current && result?.place?.book) || book
  usePageColors(worn && faceOf(worn).look)

  const startPicking = useCallback((v: FavoriteView) => {
    refocus.current = true
    favorites.startPicking(v.id)
  }, [])
  const stopPicking = useCallback(() => {
    refocus.current = true
    favorites.stopPicking()
  }, [])
  useBackLayer(picking, stopPicking)
  useToastLift(picking)
  useEffect(() => favorites.stopPicking, [])
  useEffect(() => {
    if (!picking) return
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog]')) stopPicking()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [picking, stopPicking])

  const onOpen = useCallback(
    (v: FavoriteView, e?: { shiftKey: boolean }) => {
      if (useFavorites.getState().picked) favorites.pick(v.id, keys, !!e?.shiftKey)
      else if (wide) {
        lookup.show({ type: 'favorite', id: v.id })
        select(v.id)
      } else {
        favorites.opened(v.id, scroller.current)
        open({ type: 'favorite', id: v.id })
      }
    },
    [keys, wide, open],
  )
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
      <Page testId={ids.favorites.page} state="empty">
        <EmptyFavorites book={book} />
      </Page>
    )
  return (
    <Split>
      <ListPage testId={ids.favorites.page} scrollRef={keep} data-split={current ? '' : undefined} data-picking={picking ? '' : undefined}>
        <Header all={all} shown={shown} filter={filter} picking={picking} />
        <Narrowed all={all} filter={filter} shown={shown.length} samples={samples} />
        <KeepPlace layout={[!!current, picking, columns, compact].join()} anchor={anchor} scroller={scroller} refocus={refocus}>
          {shown.length ? (
            <FavoriteList sheets={sheets} total={shown.length} current={current} picked={picked} onOpen={onOpen} onMenu={onMenu} onRemove={remove} />
          ) : (
            <NothingFound filter={filter} />
          )}
        </KeepPlace>
        <RowMenu v={target} control={menu} onOpen={onOpen} onSelect={startPicking} />
      </ListPage>
      {picking && <PickBar keys={keys} chosen={chosen} onExit={stopPicking} />}
      {current && (
        <ResultPlace value="here">
          <Detail testId={ids.favorites.detail} label={t('detail')} scrollRef={lookupScroll}>
            {showing && (
              <>
                <BackLayer close={close} />
                <SavedView r={result} place="pane" book={book} onClose={close} />
              </>
            )}
          </Detail>
        </ResultPlace>
      )}
    </Split>
  )
}
