import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import type { LookupRecord } from '@yuibook/shared'
import { hasSource } from '@yuibook/shared'
import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, clearLookups, faceOf, forgetLookup, getData, historyRef, lookupHistory, resolveResult, run, useData, useDataShallow, useNativeLang } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, Pressable, Seal, toast } from '../../ui/index.ts'
import { groupHistoryByDate } from './historyGroups.ts'
import { lookup } from './store.ts'

const SHORT = 12

const SecHead = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: '4px 8px',
  minHeight: 44,
  margin: '16px 2px 6px',
  flexWrap: 'wrap',
  '& > h2': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 600, color: role('on-surface'), marginRight: 'auto' },
})
const RailHead = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 44,
  // 标题、日期和每一条的图标从同一条线开始
  padding: '0 10px 4px',
  '& > h2': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 600, color: role('on-surface'), marginRight: 'auto' },
})
const SheetCard = styled('div')({
  background: role('paper'),
  borderRadius: corner.surface,
  overflow: 'hidden',
})
const RailList = styled('ul')({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
})
const CardList = styled('ul')({
  display: 'flex',
  flexDirection: 'column',
  '& > li + li': {
    position: 'relative',
    '&::before': {
      content: '""',
      position: 'absolute',
      top: 0,
      left: 16,
      right: 16,
      height: 1,
      background: role('outline-variant'),
      opacity: 0.7,
    },
  },
})
const RowShell = styled('li', { shouldForwardProp: (p) => p !== 'rail' && p !== 'active' })<{ rail?: boolean | undefined; active?: boolean | undefined }>(({ rail, active }) => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
  borderRadius: rail ? radius.row : 0,
  backgroundColor: active ? role('secondary-container') : 'transparent',
  '--row-state': '0%',
  backgroundImage: 'linear-gradient(color-mix(in srgb, currentColor var(--row-state), transparent) 0 0)',
  color: active ? role('on-secondary-container') : role('on-surface'),
  '& > .remove': {
    flex: 'none',
    marginRight: rail ? 2 : 6,
    color: active ? role('on-secondary-container') : role('on-surface-variant'),
  },
  '@media (hover: hover)': {
    '&:hover': { '--row-state': '8%' },
    '& > .remove': { opacity: 0, transition: 'opacity .14s ease' },
    '&:hover > .remove, &:focus-within > .remove': { opacity: 1 },
  },
  '&:has(> .entry:active)': { '--row-state': '12%' },
  '@media (hover: none)': {
    '& > .remove': { opacity: 0.72 },
  },
}))
const RowButton = styled(Pressable, { shouldForwardProp: (p) => p !== 'rail' })<{ rail?: boolean | undefined }>(({ rail }) => ({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
  gap: rail ? 10 : 12,
  minHeight: rail ? 56 : 60,
  padding: rail ? '9px 6px 9px 10px' : '11px 6px 11px 16px',
  borderRadius: rail ? radius.row : 0,
  color: 'inherit',
  backgroundImage: 'none',
  '& > .sym': {
    flex: 'none',
    width: 24,
    display: 'grid',
    placeItems: 'center',
    color: role('primary'),
    '[aria-current=true] &': { color: 'inherit' },
  },
  '& > .body': {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  '& .head': {
    display: 'flex',
    alignItems: 'baseline',
    gap: 6,
    minWidth: 0,
  },
  // 放不下时先省略读音，查的字尽量写全
  '& .query': {
    flex: '0 1 auto',
    fontSize: rail ? typeSize.body : typeSize.subtitle,
    lineHeight: '24px',
    fontWeight: 600,
    ...ellipsis,
  },
  '& .reading': {
    fontSize: typeSize.labelSmall,
    lineHeight: '18px',
    color: role('on-surface-variant'),
    '[aria-current=true] &': { color: 'inherit', opacity: 0.85 },
    flex: '1 1 0',
    ...ellipsis,
  },
  '& .meaning': {
    fontSize: typeSize.captionSmall,
    lineHeight: '19px',
    color: role('on-surface-variant'),
    '[aria-current=true] &': { color: 'inherit', opacity: 0.9 },
    ...ellipsis,
  },
}))
const DateHeading = styled('h3')({
  fontSize: typeSize.labelSmall,
  lineHeight: '18px',
  fontWeight: 600,
  color: role('primary'),
  margin: '14px 10px 6px',
})
const EmptyBox = styled('p')({
  padding: '22px 16px',
  textAlign: 'center',
  fontSize: typeSize.caption,
  lineHeight: '22px',
  color: role('on-surface-variant'),
  '&[data-rail]': { padding: '4px 10px', textAlign: 'left' },
})
const AllTop = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 56,
  padding: '6px 12px 6px 6px',
  flex: 'none',
  '& > h1': { flex: 1, minWidth: 0, fontSize: typeSize.titleSmall, lineHeight: '28px', fontWeight: 600, ...ellipsis },
})

export function itemMeta(item: LookupRecord): { image: boolean; saved: boolean; book: Book | undefined; kind: 'word' | 'phrase' | 'sentence' | 'grammar' | 'image'; reading: string } {
  const data = getData()
  const resolved = resolveResult(data, historyRef(data, item))
  const book = resolved?.place?.book ?? (item.ref.type === 'word' || item.ref.type === 'sentence' || item.ref.type === 'grammar' ? data.library.book(item.ref.bookId) : undefined)
  const kind = resolved?.kind ?? item.snapshot?.kind ?? (item.ref.type === 'free' ? item.ref.result.kind : item.ref.type === 'sentence' ? 'sentence' : 'word')
  const reading = resolved?.reading || item.snapshot?.reading || (item.ref.type === 'free' ? item.ref.result.reading : '') || ''
  const favorite = resolved && data.records.favorites.get(resolved.draft.id)
  return { image: kind === 'image' || !!resolved?.origin?.image, saved: !!favorite && !!resolved && hasSource(favorite, resolved.draft), book, kind, reading: reading !== item.query ? reading : '' }
}

export const HistorySource = createContext('all')
export function sourceOf(meta: ReturnType<typeof itemMeta>) {
  return meta.book ? 'book/' + meta.book.id : meta.image ? 'image' : 'text'
}
function useMatching(query: string) {
  const source = useContext(HistorySource)
  return useDataShallow((s) => lookupHistory(s, query).filter((item) => source === 'all' || sourceOf(itemMeta(item)) === source))
}
function HistoryEntryRow({ item, rail = false, active = false, preferredNative, onOpened }: { item: LookupRecord; rail?: boolean; active?: boolean; preferredNative: string; onOpened?: (() => void) | undefined }) {
  const { t } = useTranslation(['lookup', 'common'])
  const { book, kind, reading, saved } = itemMeta(item)
  const langLabel = item.explainLang && item.explainLang !== preferredNative ? nativeLanguages.find((v) => v.code === item.explainLang)?.label : ''
  const sub = [item.meaning, langLabel, saved && t('common:action.saved')].filter(Boolean).join(' · ')
  return (
    <RowShell rail={rail} active={active}>
      <RowButton
        className="entry"
        rail={rail}
        data-testid={ids.lookup.history}
        data-id={item.query}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          lookup.open(historyRef(getData(), item), { history: item })
          onOpened?.()
        }}
      >
        <span className="sym" aria-hidden="true">
          {book ? <Seal face={faceOf(book)} size={24} /> : <Icon name={kind === 'image' ? 'photo' : kind === 'sentence' ? 'list' : 'clock'} size={18} />}
        </span>
        <span className="body">
          <span className="head">
            <BookText as="span" className="query" lang={item.lang}>
              {item.query}
            </BookText>
            {reading && (
              <BookText as="span" className="reading" lang={item.lang}>
                {reading}
              </BookText>
            )}
          </span>
          {sub && <span className="meaning">{sub}</span>}
        </span>
      </RowButton>
      <IconButton
        className="remove"
        testId={ids.lookup.historyRemove}
        data-id={item.query}
        icon="close"
        iconSize={18}
        label={t('history.remove', { query: item.query })}
        hint={t('history.removeShort')}
        onClick={() => toast(t('history.removed', { query: item.query.length > SHORT ? `${item.query.slice(0, SHORT)}…` : item.query }), { label: t('common:action.undo'), run: run(forgetLookup({ id: item.id })) })}
      />
    </RowShell>
  )
}

/** 手机和窄分屏首页上的“最近查询”（最多 3 条 + 全部）。hideEmpty 用于结果页键入新词时只展示确有命中的记录 */
export function RecentHistoryCard({ query, onOpenAll, hideEmpty = false }: { query: string; onOpenAll(): void; hideEmpty?: boolean }) {
  const { t } = useTranslation(['lookup', 'common'])
  const preferred = useNativeLang()
  // 订阅 books / favorites，确保书目或收藏变化时刷新元数据
  useData((s) => s.library)
  const list = useMatching(query)
  const filtering = !!query.trim()
  const total = useData((s) => s.records.lookups.size)
  const source = useContext(HistorySource)
  // 选了来源以后一条也没有，要说一声，不能整块消失
  if (!list.length && (hideEmpty || (!filtering && (source === 'all' || !total)))) return null
  const shown = list.slice(0, filtering ? 5 : 3)
  const clear = () => toast(t('history.cleared', { count: list.length }), { label: t('common:action.undo'), run: run(clearLookups({})) })
  return (
    <section>
      <SecHead>
        <h2>{filtering ? t('history.matchingShort') : t('history.recent')}</h2>
        {!filtering && list.length > 1 && (
          <Button testId={ids.lookup.historyClear} aria-label={t('history.clear')} onClick={clear}>
            {t('history.clearShort')}
          </Button>
        )}
        {total > 0 && (
          <Button testId={ids.lookup.historyAll} iconEnd="chevronRight" edge="end" onClick={onOpenAll}>
            {t('history.allShort')}
          </Button>
        )}
      </SecHead>
      {list.length === 0 ? (
        <SheetCard>
          <EmptyBox data-testid={ids.lookup.historyEmpty}>{t('history.noMatch')}</EmptyBox>
        </SheetCard>
      ) : (
        <SheetCard>
          <CardList>
            {shown.map((item) => (
              <HistoryEntryRow key={item.id} item={item} preferredNative={preferred} />
            ))}
          </CardList>
        </SheetCard>
      )}
    </section>
  )
}

/** 桌面端和宽屏平板右侧常驻的按日期分组历史栏（首页和结果页均保留，高亮当前条目） */
export function HistoryRail({ query, currentId }: { query: string; currentId: string | null }) {
  const { t, i18n } = useTranslation(['lookup', 'common'])
  const preferred = useNativeLang()
  useData((s) => s.library)
  const list = useMatching(query)
  const source = useContext(HistorySource)
  const total = useData((x) => x.records.lookups.size)
  const filtering = !!query.trim()
  const groups = groupHistoryByDate(list, { today: t('history.today'), yesterday: t('history.yesterday'), undated: t('history.undated'), locale: i18n.language })
  const clear = () => toast(t('history.cleared', { count: list.length }), { label: t('common:action.undo'), run: run(clearLookups({})) })
  return (
    <>
      <RailHead>
        <h2>{filtering ? t('history.matchingShort') : t('history.recent')}</h2>
        {!filtering && list.length > 1 && (
          <Button testId={ids.lookup.historyClear} edge="end" aria-label={t('history.clear')} onClick={clear}>
            {t('history.clearShort')}
          </Button>
        )}
      </RailHead>
      {!list.length ? (
        <EmptyBox data-rail="" data-testid={ids.lookup.historyEmpty}>
          {filtering || (source !== 'all' && total) ? t('history.noMatch') : t('history.empty')}
        </EmptyBox>
      ) : (
        groups.map((group) => (
          <div key={group.key}>
            <DateHeading>{group.label}</DateHeading>
            <RailList>
              {group.items.map((item) => (
                <HistoryEntryRow key={item.id} item={item} rail active={currentId === item.id} preferredNative={preferred} />
              ))}
            </RailList>
          </div>
        ))
      )}
    </>
  )
}

/** 手机端“全部”展开后的完整按日期分组历史页 */
export function AllHistoryView({ query, onBack, onOpened }: { query: string; onBack(): void; onOpened(): void }) {
  const { t, i18n } = useTranslation(['lookup', 'common'])
  const preferred = useNativeLang()
  useData((s) => s.library)
  const list = useMatching(query)
  const groups = groupHistoryByDate(list, { today: t('history.today'), yesterday: t('history.yesterday'), undated: t('history.undated'), locale: i18n.language })
  const clear = () => toast(t('history.cleared', { count: list.length }), { label: t('common:action.undo'), run: run(clearLookups({})) })
  return (
    <div data-testid={ids.lookup.historyView} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <AllTop>
        <IconButton testId={ids.lookup.back} icon="back" size="medium" label={t('back')} onClick={onBack} />
        <h1>{t('history.allTitle')}</h1>
        {list.length > 1 && (
          <Button testId={ids.lookup.historyClear} edge="end" aria-label={t('history.clear')} onClick={clear}>
            {t('history.clearShort')}
          </Button>
        )}
      </AllTop>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 16px 24px' }}>
        {!list.length ? (
          <SheetCard>
            <EmptyBox data-testid={ids.lookup.historyEmpty}>{query.trim() ? t('history.noMatch') : t('history.empty')}</EmptyBox>
          </SheetCard>
        ) : (
          groups.map((group) => (
            <div key={group.key}>
              <DateHeading>{group.label}</DateHeading>
              <SheetCard>
                <CardList>
                  {group.items.map((item) => (
                    <HistoryEntryRow key={item.id} item={item} preferredNative={preferred} onOpened={onOpened} />
                  ))}
                </CardList>
              </SheetCard>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
