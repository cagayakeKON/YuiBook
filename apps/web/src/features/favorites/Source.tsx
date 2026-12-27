import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type ReactNode, type PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, type FavoriteFilter, type FavoriteView, faceOf, filterFavorites, useData, variants } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, hitArea, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Popup, Pressable, SearchField, ToggleChip, useBackLayer, useMenu } from '../../ui/index.ts'
import { MiniCover, Stack } from './covers.tsx'
import { favorites } from './store.ts'

const matches = (label: string, q: string) => label.toLowerCase().includes(q.trim().toLowerCase())
const QUICK_TAG_LIMIT = 4

const Picker = styled(Pressable)(({ theme }) => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flex: '0 1 auto',
  minWidth: 44,
  maxWidth: '35%',
  height: 36,
  padding: '0 7px 0 6px',
  borderRadius: corner.panel,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  '& > .name': ellipsis,
  '& > svg:last-of-type': { width: 16, height: 16, transition: 'transform .22s cubic-bezier(.2,0,0,1)' },
  '&[aria-expanded=true] > svg:last-of-type': { transform: 'rotate(180deg)' },
  '&[data-on]': { color: role('primary'), background: role('primary-container') },
  '&::after': hitArea(4, 0)['&::after'],
  [theme.breakpoints.down('sm')]: { maxWidth: '40%', gap: 4, padding: '0 4px', fontSize: typeSize.captionSmall, '& > :not(.name):not(svg:last-of-type)': { display: 'none' }, '&[data-on]': { paddingInline: 8 } },
}))

const SheetWrap = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 auto',
  minHeight: 0,
  maxHeight: 'min(620px, var(--popup-height, 78dvh))',
  '@media (max-width:599.95px)': { flex: '0 1 auto', maxHeight: 'var(--popup-height)', '& [aria-pressed=false] > small:last-child': { marginRight: 28 } },
  willChange: 'transform',
})
const HandleArea = styled('div')({
  flex: 'none',
  display: 'flex',
  justifyContent: 'center',
  padding: '10px 0 4px',
  touchAction: 'none',
  cursor: 'grab',
  '& > span': { width: 36, height: 4, borderRadius: corner.capsule, background: role('outline-variant') },
})
const SheetHead = styled('div')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
  marginBottom: 4,
  '& > h2': { flex: 1, minWidth: 0, margin: 0, fontSize: typeSize.bodyLarge, lineHeight: '24px', fontWeight: 600, ...ellipsis },
  '& > .back': { marginLeft: -8 },
  '& > .close': { marginRight: -8 },
})
const SearchBox = styled('div')({
  flex: 'none',
  marginBottom: 8,
})
const ScrollArea = styled('div')({
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
})
const List = styled('div')({ marginInline: 0 })
const Item = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: 10,
  width: '100%',
  minHeight: 44,
  padding: '8px 10px',
  borderRadius: corner.control,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  textAlign: 'left',
  '& > svg': { flex: 'none', width: 18, height: 18, color: role('on-surface-variant') },
  '& > .name': { flex: 1, minWidth: 0, overflowWrap: 'anywhere' },
  '@media (max-width:599.95px)': { paddingBlock: 10, minHeight: 46, fontSize: typeSize.bodySmall, '& > small': { fontSize: typeSize.caption }, '&[aria-pressed=true] > small': { color: 'inherit' } },
  '& > small': { flex: 'none', fontSize: typeSize.captionSmall, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '&[aria-pressed=true]': { fontWeight: 600, color: role('primary'), background: `color-mix(in srgb, ${role('primary-container')} 55%, transparent)`, '& > svg': { color: 'inherit' } },
})
const TagSection = styled('div')({
  marginTop: 8,
  paddingTop: 10,
  borderTop: `1px solid ${role('outline-variant')}`,
  '& > .tag-head': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    '& > h3': { margin: 0, fontSize: typeSize.captionSmall, lineHeight: '18px', fontWeight: 600, color: role('on-surface-variant') },
  },
  '& > .chips': {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    '& .MuiChip-root, & button': { maxWidth: '100%' },
  },
})
const AllTagsBtn = styled(Pressable)({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 36,
  padding: '0 8px',
  borderRadius: corner.panel,
  fontSize: typeSize.captionSmall,
  fontWeight: 500,
  color: role('primary'),
  '& > svg': { width: 16, height: 16 },
})
const EmptyText = styled('p')({
  margin: '16px 6px',
  textAlign: 'center',
  fontSize: typeSize.caption,
  color: role('on-surface-variant'),
})
/** 书多的时候只有上面滚，这一行一直在 */
const Foot = styled('div')({
  flexShrink: 0,
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
  marginTop: 8,
  paddingTop: 10,
  background: 'inherit',
  '@media (max-width:599.95px)': { marginTop: 14, paddingTop: 12, '& > button': { minHeight: 44 }, '& > button:last-child': { minWidth: '48%' } },
  borderTop: `1px solid ${role('outline-variant')}`,
})

/** 从哪里来的：哪本书、自己加的、查询里存的、谁存的。一次只看一种 */
interface Origin {
  id: string
  label: string
  mark: ReactNode
  part: Pick<FavoriteFilter, 'bookId' | 'from' | 'by'>
}
const NOWHERE = { bookId: '', from: '', by: '' } as const
const same = (a: Origin['part'], b: Origin['part']) => a.bookId === b.bookId && a.from === b.from && a.by === b.by
function useOrigins(all: FavoriteView[]): Origin[] {
  const { t } = useTranslation('favorites')
  return useMemo(() => {
    const books = [...new Map(all.flatMap(variants).flatMap((v) => (v.book ? [[v.book.id, v.book] as const] : []))).values()]
    const mine = all.flatMap(variants).filter((v) => !v.record.by)
    return [
      { id: 'all', label: t('source.all'), mark: <Icon name="library" />, part: NOWHERE },
      ...books.map((b) => ({ id: `book:${b.id}`, label: b.title, mark: <MiniCover face={faceOf(b)} />, part: { ...NOWHERE, bookId: b.id } })),
      ...(['own', 'lookup'] as const).flatMap((from) => (mine.some((v) => v.record.source.from === from) ? [{ id: `from:${from}`, label: t(from === 'own' ? 'fromOwn' : 'fromLookup'), mark: <Icon name={from === 'own' ? 'edit' : 'ask'} />, part: { ...NOWHERE, from } }] : [])),
      ...[...new Set(all.flatMap((v) => v.record.by ?? []))].map((by) => ({ id: `by:${by}`, label: t('fromApp', { by }), mark: <Icon name="spark" />, part: { ...NOWHERE, by } })),
    ]
  }, [all, t])
}

/** 标题旁边的来源，点开能选书和标签。手机端原生风格底部面板，确认后生效 */
export function Source({ all, filter, count, brief }: { all: FavoriteView[]; filter: FavoriteFilter; count: number /** 只放得下一个图标 */; brief: boolean }) {
  const { t } = useTranslation(['favorites', 'common'])
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const menu = useMenu()
  const [draft, change] = useState(filter)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [subpage, setSubpage] = useState<'main' | 'tags'>('main')
  const [tagQuery, setTagQuery] = useState('')
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ id: number; startY: number; startT: number } | null>(null)

  const open = menu.place !== null
  useBackLayer(open && subpage === 'tags', () => setSubpage('main'))

  const active = open ? draft : filter
  const records = useData((s) => s.records)
  const origins = useOrigins(all)
  const tags = useMemo(() => allTags(records), [records])
  const now = origins.find((o) => same(o.part, active)) ?? (origins[0] as Origin)
  // 关闭时不遍历收藏。展开时按同一份草稿统计，避免为每个来源和标签重复搜索、排序整库。
  const counts = useMemo(() => {
    const perSource = new Map<string, number>()
    const perTag = new Map<string, number>()
    const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)
    if (open) {
      const candidates = filterFavorites(all, { ...active, ...NOWHERE, tagId: '', order: 'recent' })
      for (const v of candidates) {
        const sources = variants(v)
        if ((!active.bookId || sources.some((o) => o.book?.id === active.bookId)) && (!active.by || v.record.by === active.by) && (!active.from || (!v.record.by && sources.some((o) => o.record.source.from === active.from)))) {
          add(perTag, '')
          for (const tag of v.tags) add(perTag, tag.id)
        }
        if (active.tagId && !v.tags.some((tag) => tag.id === active.tagId)) continue
        add(perSource, 'all')
        for (const origin of new Set(sources.flatMap((o) => (o.book ? ['book:' + o.book.id] : !o.record.by && o.record.source.from !== 'book' ? ['from:' + o.record.source.from] : [])))) add(perSource, origin)
        if (v.record.by) add(perSource, 'by:' + v.record.by)
      }
    }
    return { perSource, perTag }
  }, [active, all, open])
  const tagCountOf = (tagId: string) => counts.perTag.get(tagId) ?? 0
  const covers = useMemo(() => (phone ? [] : [...new Map(all.flatMap((v) => (v.book ? [[v.book.id, v.book] as const] : []))).values()].slice(0, 3)), [phone, all])
  const narrowed = now.id !== 'all' || !!active.tagId

  const openPanel = (e: Parameters<typeof menu.open>[0]) => {
    change(filter)
    setSearchOpen(false)
    setQuery('')
    setSubpage('main')
    setTagQuery('')
    setDragY(0)
    setDragging(false)
    menu.open(e)
  }

  const resetOnExit = () => {
    setSearchOpen(false)
    setQuery('')
    setSubpage('main')
    setTagQuery('')
    setDragY(0)
    setDragging(false)
  }

  // 拖柄下拉关闭（不干扰下方列表滚动）
  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!phone) return
    dragRef.current = { id: e.pointerId, startY: e.clientY, startT: performance.now() }
    setDragging(true)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }
  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    setDragY(Math.max(0, e.clientY - d.startY))
  }
  const onHandleEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    setDragging(false)
    const dy = Math.max(0, e.clientY - d.startY)
    const dt = Math.max(1, performance.now() - d.startT)
    if (dy > 72 || (dy > 32 && dy / dt > 0.45)) {
      setDragY(0)
      menu.close()
    } else {
      setDragY(0)
    }
  }

  const trimmedQuery = query.trim()
  const visibleOrigins = trimmedQuery ? origins.filter((o) => matches(o.label, trimmedQuery)) : origins
  const matchingTags = trimmedQuery ? tags.filter((x) => matches(x.name, trimmedQuery)) : tags
  const manyTags = tags.length > QUICK_TAG_LIMIT && !trimmedQuery
  const quickTags = useMemo(() => {
    if (!manyTags) return matchingTags
    const picked = tags.find((x) => x.id === active.tagId)
    const rest = tags.filter((x) => x.id !== active.tagId)
    return picked ? [picked, ...rest.slice(0, 1)] : rest.slice(0, 2)
  }, [manyTags, matchingTags, tags, active.tagId])

  const subpageTags = useMemo(() => {
    const filtered = tagQuery.trim() ? tags.filter((x) => matches(x.name, tagQuery)) : tags
    return [...filtered].sort((a, b) => Number(b.id === active.tagId) - Number(a.id === active.tagId))
  }, [tags, tagQuery, active.tagId])

  const totalMatches = open ? tagCountOf(active.tagId) : count

  return (
    <>
      {brief ? (
        <IconButton testId={ids.favorites.filter} icon="filter" tone={narrowed ? 'tonal' : undefined} label={t('source.label', { name: now.label })} aria-haspopup="dialog" aria-expanded={open} onClick={openPanel} />
      ) : (
        <Picker data-testid={ids.favorites.filter} data-on={narrowed ? '' : undefined} aria-label={t('source.label', { name: now.label })} aria-haspopup="dialog" aria-expanded={open} onClick={openPanel}>
          {now.id !== 'all' ? now.mark : <Stack>{covers.map((b) => <MiniCover key={b.id} face={faceOf(b)} />).reverse()}</Stack>}
          <span className="name">{now.label}</span>
          <Icon name="chevronDown" />
        </Picker>
      )}
      <Popup phoneSheet="content" control={menu} testId={ids.favorites.filterPanel} label={t('source.title')} align="left" width={340} onExited={resetOnExit}>
        <SheetWrap style={phone && (dragY > 0 || dragging) ? { transform: `translate3d(0, ${dragY}px, 0)`, transition: dragging ? 'none' : 'transform 220ms cubic-bezier(.22,1,.36,1)' } : undefined}>
          {phone && (
            <HandleArea onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={onHandleEnd} onPointerCancel={onHandleEnd}>
              <span />
            </HandleArea>
          )}
          {subpage === 'tags' ? (
            <>
              <SheetHead>
                <IconButton className="back" testId={ids.favorites.filterTagBack} icon="back" label={t('common:action.back')} onClick={() => setSubpage('main')} />
                <h2>{`${t('tags')} (${tags.length})`}</h2>
                <IconButton className="close" testId={ids.favorites.filterClose} icon="close" label={t('common:action.close')} onClick={menu.close} />
              </SheetHead>
              <SearchBox>
                <SearchField testId={ids.favorites.searchTag} size="small" label={t('tags')} placeholder={t('tags')} clearLabel={t('common:action.clear')} value={tagQuery} onChange={setTagQuery} />
              </SearchBox>
              <ScrollArea>
                <List>
                  {!tagQuery.trim() && (
                    <Item
                      data-testid={ids.favorites.filterOption}
                      data-id="tag:any"
                      aria-pressed={!active.tagId}
                      onClick={() => {
                        change({ ...active, tagId: '' })
                        setSubpage('main')
                      }}
                    >
                      <Icon name="tag" />
                      <span className="name">{t('source.anyTag')}</span>
                      <small>{tagCountOf('')}</small>
                      {!active.tagId && <Icon name="check" />}
                    </Item>
                  )}
                  {subpageTags.map((tag) => (
                    <Item
                      key={tag.id}
                      data-testid={ids.favorites.filterOption}
                      data-id={`tag:${tag.id}`}
                      aria-pressed={active.tagId === tag.id}
                      onClick={() => {
                        change({ ...active, tagId: active.tagId === tag.id ? '' : tag.id })
                        setSubpage('main')
                      }}
                    >
                      <Icon name="tag" />
                      <span className="name">{tag.name}</span>
                      <small>{tagCountOf(tag.id)}</small>
                      {active.tagId === tag.id && <Icon name="check" />}
                    </Item>
                  ))}
                  {subpageTags.length === 0 && <EmptyText>{t('source.none')}</EmptyText>}
                </List>
              </ScrollArea>
            </>
          ) : (
            <>
              <SheetHead>
                <h2>{t('source.title')}</h2>
                <IconButton
                  testId={ids.favorites.filterSearchToggle}
                  icon="search"
                  iconSize={20}
                  pressed={searchOpen}
                  label={t('source.searchHint')}
                  onClick={() => {
                    setSearchOpen((v) => {
                      if (v) setQuery('')
                      return !v
                    })
                  }}
                />
                <IconButton className="close" testId={ids.favorites.filterClose} icon="close" label={t('common:action.close')} onClick={menu.close} />
              </SheetHead>
              {searchOpen && (
                <SearchBox>
                  <SearchField testId={ids.favorites.searchSource} size="small" label={t('source.searchHint')} placeholder={t('source.searchHint')} clearLabel={t('common:action.clear')} value={query} onChange={setQuery} />
                </SearchBox>
              )}
              <ScrollArea>
                <List>
                  {visibleOrigins.map((o) => (
                    <Item key={o.id} data-testid={ids.favorites.filterOption} data-id={o.id} aria-pressed={o === now} onClick={() => change({ ...active, ...o.part })}>
                      {o.mark}
                      <span className="name">{o.label}</span>
                      <small>{counts.perSource.get(o.id) ?? 0}</small>
                      {o === now && <Icon name="check" />}
                    </Item>
                  ))}
                </List>
                {tags.length > 0 && (trimmedQuery ? matchingTags.length > 0 : true) && (
                  <TagSection>
                    <div className="tag-head">
                      <h3>{t('tags')}</h3>
                      {manyTags && (
                        <AllTagsBtn
                          data-testid={ids.favorites.filterTagAll}
                          onClick={() => {
                            setTagQuery('')
                            setSubpage('tags')
                          }}
                        >
                          {t('source.allTags', { count: tags.length })}
                          <Icon name="chevronRight" />
                        </AllTagsBtn>
                      )}
                    </div>
                    <div className="chips">
                      {!trimmedQuery && <ToggleChip testId={ids.favorites.filterOption} id="tag:any" label={t('source.anyTag')} pressed={!active.tagId} onClick={() => change({ ...active, tagId: '' })} />}
                      {quickTags.map((tag) => (
                        <ToggleChip key={tag.id} testId={ids.favorites.filterOption} id={`tag:${tag.id}`} label={`${tag.name} (${tagCountOf(tag.id)})`} pressed={active.tagId === tag.id} onClick={() => change({ ...active, tagId: active.tagId === tag.id ? '' : tag.id })} />
                      ))}
                    </div>
                  </TagSection>
                )}
                {trimmedQuery && visibleOrigins.length === 0 && matchingTags.length === 0 && <EmptyText>{t('source.none')}</EmptyText>}
              </ScrollArea>
              <Foot>
                <Button testId={ids.favorites.filterReset} disabled={!narrowed} onClick={() => change({ ...active, ...NOWHERE, tagId: '' })}>
                  {t('source.reset')}
                </Button>
                <Button
                  testId={ids.favorites.filterDone}
                  variant="filled"
                  onClick={() => {
                    favorites.filter(active)
                    menu.close()
                  }}
                >
                  {t('source.see', { count: totalMatches })}
                </Button>
              </Foot>
            </>
          )}
        </SheetWrap>
      </Popup>
    </>
  )
}

const Line = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 2px 10px' })
const Chosen = styled(Button)({ height: 34, minWidth: 0, maxWidth: 'min(100%,280px)', padding: '0 8px 0 12px', gap: 6, fontSize: typeSize.captionSmall, '& > .label': ellipsis, '& > .MuiButton-startIcon > svg, & > .MuiButton-endIcon > svg': { width: 16, height: 16 }, '& > .MuiButton-endIcon': { marginLeft: 0 } })
/** 标题栏上看不出来的筛选写在这里，点一下去掉。没有就没有这一行 */
export function Narrowed({ filter }: { filter: FavoriteFilter }) {
  const { t } = useTranslation('favorites')
  const tag = useData((s) => allTags(s.records).find((x) => x.id === filter.tagId))
  if (!tag && !filter.mine) return null
  return (
    <Line>
      {tag && (
        <Chosen testId={ids.favorites.filterChip} data-id={`tag:${tag.id}`} variant="tonal" icon="tag" iconEnd="close" aria-label={t('unfilter', { name: tag.name })} onClick={() => favorites.filter({ tagId: '' })}>
          <span className="label">{tag.name}</span>
        </Chosen>
      )}
      {filter.mine && (
        <Chosen testId={ids.favorites.filterChip} data-id="mine" variant="tonal" iconEnd="close" aria-label={t('unfilter', { name: t('mine') })} onClick={() => favorites.filter({ mine: false })}>
          <span className="label">{t('mine')}</span>
        </Chosen>
      )}
    </Line>
  )
}
