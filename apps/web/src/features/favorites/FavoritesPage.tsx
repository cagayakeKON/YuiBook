import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { favoriteKinds } from '@yuibook/shared'
import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { allFavorites, allTags, type Book, type FavoriteView, faceOf, filterFavorites, useCurrentBook, useData } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog, manageTagsDialog, tagDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { ellipsis, fadeBelow, radius, role } from '../../theme/index.ts'
import {
  ActionMenu,
  Button,
  FootNote,
  IconButton,
  type MenuControl,
  Nothing,
  Page,
  Panel,
  Pick,
  SearchField,
  Segmented,
  useKeepScroll,
  useMenu,
  usePageColors,
  useToastLift,
} from '../../ui/index.ts'
import { LookupView, lookup, lookupScroll, ResultPlace, useAsk, useLookup, useOpenResult, useShownResult } from '../lookup/index.ts'
import { useFavoriteActions } from './actions.ts'
import { EmptyFavorites } from './EmptyFavorites.tsx'
import { FavoriteList } from './FavoriteList.tsx'
import { PickBar } from './PickBar.tsx'
import { favorites, useFavorites } from './store.ts'

/** 宽屏左边列表、右边详情；窄的时候先列表后详情 */
const Split = styled('div')({ display: 'flex', height: '100%' })
const ListPage = styled(Page)(({ theme }) => ({
  flex: 1,
  '&[data-split]': { flex: 'none', width: 392, '& > .page-inner': { paddingRight: 20 } },
  [theme.breakpoints.up('lg')]: { '&[data-split]': { width: 'clamp(400px,34vw,760px)' } },
  '&[data-picking] > .page-inner': { display: 'flex', flexDirection: 'column' },
}))
const Detail = styled(Panel)({
  flex: 1,
  height: 'auto',
  margin: '12px 12px 12px 0',
  borderRadius: radius.outer,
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
}))
const DetailBody = styled('div')({ padding: '8px 8px 64px' })
/** 往下翻时筛选留在上面；手机上只留种类那一行 */
const Filters = styled('div')(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 4,
  margin: '0 -12px',
  padding: '10px 12px',
  background: role('surface'),
  '&::after': fadeBelow(role('surface')),
  '& > .MuiInputBase-root': { width: '100%' },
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
                onSelect: () => editFavoriteDialog.open({ draft: v.record, onSaved: favorites.select }),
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
  const tags = useData((s) => s.records.tags)
  const menu = useMenu()
  const { playAll, copyTable } = useFavoriteActions()
  const books = useMemo(() => [...new Set(all.map((v) => v.book).filter((b): b is Book => b !== null))], [all])
  const tagList = useMemo(() => [...tags.values()].sort((a, b) => a.order - b.order), [tags])
  const apps = useMemo(() => [...new Set(all.flatMap((v) => v.record.by ?? []))], [all])
  const only = filter.bookId ? `book:${filter.bookId}` : filter.tagId ? `tag:${filter.tagId}` : filter.by ? `by:${filter.by}` : 'all'
  const sorted = (order: 'recent' | 'book') => (filter.order === order ? { icon: 'check' as const } : {})
  const kinds = (['all', ...favoriteKinds] as const).map((kind) => {
    const count = kind === 'all' ? all.length : all.filter((v) => v.kind === kind).length
    return { value: kind, label: t(`common:kind.${kind}`), count }
  })
  return (
    <>
      <Head>
        <h1>{t('title')}</h1>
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
        <IconButton testId={ids.favorites.playAll} icon="play" tone="tonal" label={t('playAll')} disabled={!shown.length} onClick={() => playAll(shown)} />
        <IconButton testId={ids.favorites.more} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
        <IconButton
          testId={ids.favorites.add}
          icon="plus"
          label={t('add')}
          onClick={() =>
            editFavoriteDialog.open({
              ...(filter.kind === 'all' ? {} : { kind: filter.kind }),
              tags: filter.tagId ? [filter.tagId] : [],
              onSaved(id) {
                // 新加的一定要看得见
                favorites.filter({ query: '', bookId: '', by: '', kind: 'all' })
                favorites.select(id)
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
        <SearchField
          testId={ids.favorites.search}
          label={t('search')}
          placeholder={t('searchHint')}
          clearLabel={t('common:action.clear')}
          value={filter.query}
          onChange={(query) => favorites.filter({ query })}
        />
        <Segmented testId={ids.favorites.kind} label={t('kinds')} value={filter.kind} onChange={(kind) => favorites.filter({ kind })} options={kinds} />
      </Filters>
    </>
  )
}

export function FavoritesPage() {
  const { t } = useTranslation(['favorites', 'common'])
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const { filter, selected, picked } = useFavorites()
  const [params, setParams] = useSearchParams()
  const ask = useAsk()
  const open = useOpenResult()
  const book = useCurrentBook()
  const keep = useKeepScroll('favorites')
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
  const chosen = useMemo(() => all.filter((v) => picked?.has(v.id)), [all, picked])
  const wide = useMediaQuery((theme) => theme.breakpoints.up('md'))
  const split = wide && all.length > 0
  // 正在看的那一条不在列表里了，就看第一条
  const current = split ? ((shown.find((v) => v.id === selected) ?? shown[0])?.id ?? null) : null
  useLayoutEffect(() => {
    if (current) lookup.show({ type: 'favorite', id: current })
  }, [current])
  const showing = useLookup((s) => s.status !== 'home')
  const result = useShownResult()
  const worn = (split && result?.place?.book) || book
  usePageColors(worn && faceOf(worn).look)

  const picking = picked !== null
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
      else if (split) {
        favorites.select(v.id)
        lookup.show({ type: 'favorite', id: v.id })
      } else open({ type: 'favorite', id: v.id })
    },
    [shown, split, open],
  )
  const { open: openMenu } = menu
  const onMenu = useCallback(
    (v: FavoriteView, e: MouseEvent<HTMLElement>) => {
      setTarget(v)
      openMenu(e)
    },
    [openMenu],
  )
  const samples = all.filter((v) => v.record.sample).length
  const tag = allTags(records).find((x) => x.id === real.tagId)
  const none = real.query.trim() ? (
    <Nothing data-testid={ids.favorites.none}>
      <p>{t('notFound', { query: real.query.trim() })}</p>
      <Button testId={ids.favorites.lookUp} variant="tonal" size="large" icon="ask" onClick={() => ask(real.query)}>
        {t('common:action.lookUp')}
      </Button>
    </Nothing>
  ) : (
    <Nothing data-testid={ids.favorites.none}>
      <p>{tag ? t(`none.tag.${real.kind}`, { tag: tag.name }) : real.bookId ? t(`none.book.${real.kind}`) : t(`none.any.${real.kind}`)}</p>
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
        <Toolbar all={all} shown={shown} />
        <FavoriteList
          list={shown}
          current={current}
          picked={picked}
          onOpen={onOpen}
          onMenu={onMenu}
          onWalk={(v) => {
            if (!split) return
            favorites.select(v.id)
          }}
          onRemove={remove}
          none={none}
        />
        {samples > 0 && shown.length > 0 && (
          <FootNote sx={{ mt: 6, mb: picking ? 6 : 0 }}>
            {t('samples', { count: samples })}
            <Button testId={ids.favorites.clearSamples} onClick={clearSamples}>
              {t('clearSamples')}
            </Button>
          </FootNote>
        )}
        {picking && <PickBar shown={shown} picked={chosen} />}
        <RowMenu v={target} control={menu} />
      </ListPage>
      {split && showing && (current !== null || shown.length > 0) && (
        <ResultPlace value="here">
          <Detail testId={ids.favorites.detail} label={t('detail')} scrollRef={lookupScroll}>
            <DetailBody>
              <LookupView r={result} place="pane" book={book} />
            </DetailBody>
          </Detail>
        </ResultPlace>
      )}
    </Split>
  )
}
