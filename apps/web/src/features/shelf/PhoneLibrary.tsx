import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type Book, bodyOf, faceOf, percentOf, positionOf, useData } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText, FootNote, holdable, Icon, IconButton, Pressable, useLongPress } from '../../ui/index.ts'
import { CloudBadge, CloudText } from '../cloud/index.ts'
import { bookActions } from './actions.ts'
import { Jacket } from './Carousel.tsx'
import { ImportState } from './ImportState.tsx'
import { PhonePick } from './PhoneMenu.tsx'
import { type ShelfFilter, setShelf, useShelf } from './store.ts'

export function readingStatus(book: Book, at: number) {
  if (at < 0) return 'unread'
  return at >= bodyOf(book).to - 1 ? 'finished' : 'ongoing'
}
const Filters = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  alignItems: 'center',
  marginBottom: 12,
  '& .pick, & .sort': { display: 'flex', alignItems: 'center', gap: 6, padding: '0 13px', fontSize: typeSize.captionSmall, fontWeight: 500, borderRadius: corner.surface, minHeight: 44, color: role('on-surface-variant') },
  '& .pick': { backgroundColor: `color-mix(in srgb, ${role('surface-container-low')} 45%, ${role('paper')})` },
  '& [data-active]': { backgroundColor: role('primary-container'), color: role('on-primary-container') },
  '& .sort': { marginLeft: 'auto', paddingInline: 6 },
  '& > button:last-of-type': { marginRight: -8 },
  '&&:lang(en) .pick, &&:lang(en) .sort': { paddingInline: 6, fontSize: typeSize.labelSmall, gap: 4 },
  '@media(max-width:359px)': { '& .pick, & .sort': { paddingInline: 7, fontSize: typeSize.labelSmall } },
})
export function PhoneFilters({ filters, count }: { filters: { value: ShelfFilter; label: string }[]; count: number }) {
  const { t } = useTranslation('shelf')
  const { filter, phoneSort, phoneStatus, list, searching } = useShelf()
  return (
    <>
      <Filters>
        <PhonePick testId={ids.shelf.filter} label={t('language')} value={filter} options={filters} onChange={(v) => setShelf({ filter: v, limit: 8 })} />
        <PhonePick
          testId={ids.shelf.status}
          label={t('status')}
          value={phoneStatus}
          options={[
            { value: 'all', label: t('filterAll') },
            { value: 'ongoing', label: t('ongoing') },
            { value: 'unread', label: t('unread') },
            { value: 'finished', label: t('readAll') },
          ]}
          onChange={(v) => setShelf({ phoneStatus: v, limit: 8 })}
        />
        <PhonePick
          sort
          testId={ids.shelf.sort}
          label={t('sort')}
          value={phoneSort}
          options={[
            { value: 'recent', label: t('recent') },
            { value: 'title', label: t('sortTitle') },
            { value: 'author', label: t('sortAuthor') },
            { value: 'progress', label: t('sortProgress') },
          ]}
          onChange={(v) => setShelf({ phoneSort: v })}
        />
        <IconButton testId={ids.shelf.view} icon={list ? 'grid' : 'list'} label={t(list ? 'grid' : 'list')} onClick={() => setShelf({ list: !list })} />
      </Filters>
      {!searching && count > 0 && (filter !== 'all' || phoneStatus !== 'all') && <FootNote sx={{ mb: 2 }}>{t('count', { count })}</FootNote>}
    </>
  )
}
export const PhoneGrid = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
  gap: '16px clamp(12px,4cqw,22px)',
  '&[data-list]': { gridTemplateColumns: 'minmax(0,1fr)', gap: 20 },
  '& > p': { gridColumn: '1/-1' },
})
const Tile = styled('article')({
  ...holdable,
  position: 'relative',
  fontSize: typeSize.labelSmall,
  color: role('on-surface-variant'),
  lineHeight: '18px',
  '& .front': { position: 'relative' },
  '& .front > button:first-of-type': { width: '100%', backgroundImage: 'none', borderRadius: corner.bookSmall },
  '& .front > button + button': { position: 'absolute', right: 2, bottom: 2 },
  '& .stats': { minHeight: 40, display: 'flex', gap: 5, alignItems: 'center', fontVariantNumeric: 'tabular-nums', fontSize: typeSize.labelTiny },
  '& .stats > span': { height: 3, backgroundColor: `color-mix(in srgb, ${role('on-surface')} 7%,transparent)`, borderRadius: corner.indicator, flex: 1, minWidth: 0, maxWidth: 64 },
  '& .stats i': { display: 'block', height: '100%', backgroundColor: role('primary'), borderRadius: corner.indicator },
  '& .stats > .audio': { height: 14, flex: 'none', background: 'none' },
  '& .stats > button': { marginLeft: 'auto', marginRight: -13, width: 44, height: 44 },
  '&[data-list]': { display: 'grid', gridTemplateColumns: '58px minmax(0,1fr) 38px', gap: '0 14px', alignItems: 'center' },
  '&[data-list] .front': { gridRow: '1/3' },
  '&[data-list] .stats': { gridColumn: 2, minHeight: 24, alignSelf: 'start' },
  '&[data-list] .stats > button': { position: 'absolute', right: 6, top: 20, width: 44, height: 44 },
  '&[data-list] > span, &[data-list] > button': { gridColumn: '2/-1' },
  '& .caption': { alignSelf: 'end', minWidth: 0, minHeight: 44, display: 'block', backgroundImage: 'none' },
  '& .caption b': { fontSize: typeSize.body, lineHeight: 1.45, color: role('on-surface'), ...lineClamp(2), overflowWrap: 'anywhere' },
  '& .caption small': { fontSize: typeSize.captionSmall, display: 'block', ...ellipsis },
})
export function PhoneTile({ book, list }: { book: Book; list: boolean }) {
  const { t } = useTranslation(['shelf', 'common'])
  const hold = useLongPress()
  const go = useGo()
  const at = useData((s) => positionOf(s, book))
  const percent = percentOf(book, at)
  const title = t('open', { title: book.title })
  return (
    <Tile data-testid={ids.shelf.book} data-id={book.id} data-anchor={book.id} data-list={list ? '' : undefined} {...hold(bookActions.at(book.id, true))}>
      <div className="front">
        <Pressable data-testid={ids.shelf.bookCover} data-id={book.id} title={[book.title, book.author].filter(Boolean).join(' · ')} aria-label={title} onClick={(e) => go(paths.read(book.id), { book: book.id, from: e.currentTarget.querySelector('span') })}>
          <Jacket face={faceOf(book)} morph={book.id} />
        </Pressable>
        <CloudBadge book={book} />
      </div>
      {list && (
        <Pressable className="caption" data-testid={ids.shelf.bookTitle} data-id={book.id} onClick={() => go(paths.read(book.id), { book: book.id })}>
          <BookText as="b" lang={book.lang}>
            {book.title}
          </BookText>
          <BookText as="small" lang={book.lang}>
            {book.author}
          </BookText>
        </Pressable>
      )}
      <div className="stats">
        {at < 0 ? (
          t('unread')
        ) : (
          <>
            <span>
              <i style={{ width: `${percent}%` }} />
            </span>
            {percent}%
          </>
        )}
        {book.recording && (
          <span role="img" aria-label={t('audiobook')} className="audio">
            <Icon name="headphones" size={13} />
          </span>
        )}
        <IconButton testId={ids.shelf.bookMenu} data-id={book.id} icon="more" iconSize={17} label={t('common:action.moreOf', { title: book.title })} aria-haspopup="dialog" onClick={bookActions.onButton(book.id, true)} />
      </div>
      <ImportState bookId={book.id} />
      <CloudText book={book} under />
    </Tile>
  )
}
