import { styled } from '@mui/material/styles'
import { type ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, type FavoriteFilter, type FavoriteView, faceOf, filterFavorites, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, hitArea, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Popup, Pressable, ToggleChip, useMenu } from '../../ui/index.ts'
import { MiniCover, Stack } from './covers.tsx'
import { favorites } from './store.ts'

const matches = (label: string, q: string) => label.toLowerCase().includes(q.trim().toLowerCase())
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
  '& > svg:last-of-type': { width: 16, height: 16 },
  '&[data-on]': { color: role('primary'), background: role('primary-container') },
  '&::after': hitArea(4, 0)['&::after'],
  [theme.breakpoints.down('sm')]: { maxWidth: '40%', gap: 4, padding: '0 4px', fontSize: typeSize.captionSmall, '& > :not(.name):not(svg:last-of-type)': { display: 'none' }, '&[data-on]': { paddingInline: 8 } },
}))
const List = styled('div')({ margin: '8px -9px 0' })
const Item = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: 9,
  width: '100%',
  minHeight: 44,
  padding: '6px 9px',
  borderRadius: corner.control,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  textAlign: 'left',
  '& > svg': { flex: 'none', width: 18, height: 18, color: role('on-surface-variant') },
  '& > .name': { flex: 1, minWidth: 0, overflowWrap: 'anywhere' },
  '& > small': { flex: 'none', fontSize: typeSize.captionSmall, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '&[aria-pressed=true]': { fontWeight: 600, color: role('primary'), background: `color-mix(in srgb, ${role('primary-container')} 55%, transparent)`, '& > svg': { color: 'inherit' } },
})
const Title = styled('h2')({ margin: 0, fontSize: typeSize.body, lineHeight: '24px', fontWeight: 600 })
const Panel = styled('div')({ '& input': { font: 'inherit', color: 'inherit', background: role('surface'), borderRadius: corner.control, padding: '8px 12px', minHeight: 44, border: 'none', width: '100%' } })
const Tags = styled('div')({
  marginTop: 0,
  paddingTop: 4,
  borderTop: `1px solid ${role('outline-variant')}`,
  '& > h3': { margin: '0 0 8px', fontSize: typeSize.captionSmall, lineHeight: '18px', fontWeight: 400, color: role('on-surface-variant') },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8 },
  '& .MuiChip-root, & button': { maxWidth: '100%', height: 'auto', minHeight: 36, whiteSpace: 'normal', overflowWrap: 'anywhere', '& span': { whiteSpace: 'normal', overflowWrap: 'anywhere' } },
})
/** 书多的时候只有上面滚，这一行一直在 */
const Foot = styled('div')({ flexShrink: 0, display: 'flex', justifyContent: 'space-between', gap: 8, margin: '0 -20px -20px', padding: '6px 20px 10px 12px', background: 'inherit', borderTop: `1px solid ${role('outline-variant')}` })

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
    const books = [...new Map(all.flatMap((v) => (v.book ? [[v.book.id, v.book] as const] : []))).values()]
    const mine = all.filter((v) => !v.record.by)
    return [
      { id: 'all', label: t('source.all'), mark: <Icon name="library" />, part: NOWHERE },
      ...books.map((b) => ({ id: `book:${b.id}`, label: b.title, mark: <MiniCover face={faceOf(b)} />, part: { ...NOWHERE, bookId: b.id } })),
      ...(['own', 'lookup'] as const).flatMap((from) => (mine.some((v) => v.record.source.from === from) ? [{ id: `from:${from}`, label: t(from === 'own' ? 'fromOwn' : 'fromLookup'), mark: <Icon name={from === 'own' ? 'edit' : 'ask'} />, part: { ...NOWHERE, from } }] : [])),
      ...[...new Set(all.flatMap((v) => v.record.by ?? []))].map((by) => ({ id: `by:${by}`, label: t('fromApp', { by }), mark: <Icon name="spark" />, part: { ...NOWHERE, by } })),
    ]
  }, [all, t])
}

/** 标题旁边的来源，点开能选书和标签。确认后生效 */
export function Source({ all, filter, count, brief }: { all: FavoriteView[]; filter: FavoriteFilter; count: number /** 只放得下一个图标 */; brief: boolean }) {
  const { t } = useTranslation('favorites')
  const menu = useMenu()
  const [draft, change] = useState(filter)
  const [sourceQuery, searchSource] = useState('')
  const [tagQuery, searchTag] = useState('')
  const active = menu.place ? draft : filter
  const records = useData((s) => s.records)
  const origins = useOrigins(all)
  const tags = allTags(records)
  const now = origins.find((o) => same(o.part, active)) ?? (origins[0] as Origin)
  const countOf = (part: Origin['part']) => filterFavorites(all, { ...active, ...part }).length
  const covers = [...new Map(all.flatMap((v) => (v.book ? [[v.book.id, v.book] as const] : []))).values()].slice(0, 3)
  const narrowed = now.id !== 'all' || !!active.tagId
  return (
    <>
      {brief ? (
        <IconButton
          testId={ids.favorites.filter}
          icon="filter"
          tone={narrowed ? 'tonal' : undefined}
          label={t('source.label', { name: now.label })}
          aria-haspopup="dialog"
          aria-expanded={menu.place !== null}
          onClick={(e) => {
            change(filter)
            searchSource('')
            searchTag('')
            menu.open(e)
          }}
        />
      ) : (
        <Picker
          data-testid={ids.favorites.filter}
          data-on={now.id === 'all' ? undefined : ''}
          aria-label={t('source.label', { name: now.label })}
          aria-haspopup="dialog"
          aria-expanded={menu.place !== null}
          onClick={(e) => {
            change(filter)
            searchSource('')
            searchTag('')
            menu.open(e)
          }}
        >
          {now.id !== 'all' ? now.mark : <Stack>{covers.map((b) => <MiniCover key={b.id} face={faceOf(b)} />).reverse()}</Stack>}
          <span className="name">{now.label}</span>
          <Icon name="chevronDown" />
        </Picker>
      )}
      <Popup phoneSheet control={menu} testId={ids.favorites.filterPanel} label={t('source.title')} align="left" width={320}>
        <Panel style={{ display: 'flex', flexDirection: 'column', maxHeight: 'min(620px, var(--popup-height, 72dvh))', gap: 8 }}>
          <Title>{t('source.title')}</Title>
          <div style={{ overflowWrap: 'anywhere', maxHeight: 46, overflow: 'auto', flexShrink: 0 }}>
            {now.label} {tags.find((x) => x.id === active.tagId)?.name}
          </div>
          <input type="search" data-testid={ids.favorites.searchSource} aria-label={t('source.title')} placeholder={t('source.title')} value={sourceQuery} onChange={(e) => searchSource(e.target.value)} />
          <List style={{ overflowY: 'auto', minHeight: 44, overscrollBehavior: 'contain' }}>
            {origins
              .filter((o) => matches(o.label, sourceQuery))
              .sort((a, b) => Number(b === now) - Number(a === now))
              .map((o) => (
                <Item key={o.id} data-testid={ids.favorites.filterOption} data-id={o.id} aria-pressed={o === now} onClick={() => change({ ...active, ...o.part })}>
                  {o.mark}
                  <span className="name">{o.label}</span>
                  {o.id !== 'all' && <small>{countOf(o.part)}</small>}
                  {o === now && <Icon name="check" />}
                </Item>
              ))}
            {!origins.some((o) => matches(o.label, sourceQuery)) && t('source.none')}
          </List>
          {tags.length > 0 && (
            <>
              <input type="search" data-testid={ids.favorites.searchTag} aria-label={t('tags')} placeholder={t('tags')} value={tagQuery} onChange={(e) => searchTag(e.target.value)} />
              <Tags style={{ overflowY: 'auto', minHeight: 52, overscrollBehavior: 'contain' }}>
                <div>
                  {tags
                    .filter((x) => matches(x.name, tagQuery))
                    .sort((a, b) => Number(b.id === active.tagId) - Number(a.id === active.tagId))
                    .map((tag) => (
                      <ToggleChip key={tag.id} testId={ids.favorites.filterOption} id={`tag:${tag.id}`} label={tag.name} pressed={active.tagId === tag.id} onClick={() => change({ ...active, tagId: active.tagId === tag.id ? '' : tag.id })} />
                    ))}
                  {!tags.some((x) => matches(x.name, tagQuery)) && t('source.none')}
                </div>
              </Tags>
            </>
          )}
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
              {t('source.see', { count: menu.place ? filterFavorites(all, active).length : count })}
            </Button>
          </Foot>
        </Panel>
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
