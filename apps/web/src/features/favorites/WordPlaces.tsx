import { styled } from '@mui/material/styles'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { encounterView, type FavoriteView, loadChapters, useData, wordEncounters } from '../../data/index.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, Popup, Pressable, useMenu } from '../../ui/index.ts'
import { Incomplete, useFarPlaces } from '../finding/index.ts'
import { InlineText } from '../inline/index.ts'
import { SpeakButton } from '../player/index.ts'
import { clipFor } from './actions.ts'
import { RULE } from './look.ts'
import { markedLine } from './markedLine.ts'

const Places = styled('div')({
  flex: '1 1 auto',
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  '& > button:first-of-type': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    color: role('primary'),
    fontSize: typeSize.captionSmall,
    fontWeight: 550,
    minHeight: 44,
    gap: 4,
    padding: '4px 9px',
    overflowWrap: 'anywhere',
    isolation: 'isolate',
    '&::before': { content: '""', position: 'absolute', inset: '5px 0', borderRadius: corner.inner, background: `color-mix(in srgb,${role('primary')} 9%,${role('paper')})`, zIndex: -1 },
  },
})
const Head = styled('header')({ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, '& h2': { margin: 0, fontSize: typeSize.subtitle, fontWeight: 600 } })
const Body = styled('div')({
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  minHeight: 0,
  '& section': { padding: '11px 0', borderTop: `1px solid ${RULE}` },
  '& section>button:first-child': {
    width: '100%',
    padding: '5px 0',
    overflowWrap: 'anywhere',
    minHeight: 44,
    '& small': { display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: role('primary'), fontSize: typeSize.captionSmall, gap: 6 },
    '& q': { display: 'block', quotes: 'none', fontSize: typeSize.bodyLarge, lineHeight: 1.75, marginTop: 7 },
    '& mark': { color: role('primary'), background: 'transparent', fontWeight: 600 },
    '& .translation': { display: 'block', fontSize: typeSize.caption, marginTop: 4, lineHeight: 1.7, color: role('on-surface-variant') },
  },
  '& section>div': { display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, color: role('on-surface-variant'), fontSize: typeSize.captionSmall },
})
const BATCH = 10
export function useWordPlaces(v: FavoriteView, active: boolean) {
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const [selected, setSelected] = useState<{ id: string; key: string } | null>(null)
  const { list, incomplete, retry } = useFarPlaces(v.lang, active ? v.text : null)
  const places = useMemo(() => (active ? wordEncounters({ library, records }, v, list) : []), [active, library, records, v, list])
  if (selected && (selected.id !== v.id || !active)) setSelected(null)
  const index = selected?.id === v.id ? places.findIndex((p) => p.key === selected.key) : -1
  const place = places[index]
  const bookId = place?.book.id
  const chapter = place && 'excerpt' in place ? place.book.chapterAt(place.index)?.id : undefined
  useEffect(() => {
    if (bookId && chapter) void background(loadChapters(bookId, [chapter]), { area: 'storage', level: 'warning', code: 'storage.read', recovering: true })
  }, [bookId, chapter])
  const shown = place ? encounterView(v, place) : v
  return { shown, places, incomplete, retry, index, select: (key: string | null) => setSelected(key ? { id: v.id, key } : null) }
}

export function WordPlaces({ v, view }: { v: FavoriteView; view: ReturnType<typeof useWordPlaces> }) {
  const { t } = useTranslation(['favorites', 'common'])
  const menu = useMenu()
  const [limit, setLimit] = useState(BATCH)
  const { places, index, select } = view
  const original = !!v.place
  const count = places.length + Number(original)
  if (!count) return view.incomplete ? <Incomplete retry={view.retry} /> : null
  const label = t('study.places', { count })
  const choose = (key: string | null) => {
    select(key)
    menu.close()
  }
  const item = (x: FavoriteView, key: string | null, current: boolean) => {
    const chapter = x.place?.book.chapterAt(x.place.index)?.title
    return (
      <section key={key ?? 'original'} data-testid={ids.favorites.wordPlace} data-id={key ?? 'original'}>
        <Pressable data-testid={ids.favorites.wordPlaceText} aria-pressed={current} onClick={() => choose(key)}>
          <small>
            <span>
              {x.bookTitle}
              {chapter && chapter !== x.bookTitle ? ` · ${chapter}` : ''}
            </span>
            {current && <Icon name="check" size={18} />}
          </small>
          <BookText as="q" lang={x.lang}>
            <InlineText place={x.place} parts={markedLine(x)} />
          </BookText>
          {x.translation && (
            <span className="translation">
              <InlineText place={x.place} translated text={x.translation} />
            </span>
          )}
        </Pressable>
        <div>
          <span>{key === null ? t('study.original') : x.meaning}</span>
          <SpeakButton testId={ids.favorites.wordPlacePlay} clip={clipFor(x)} sentence iconSize={18} />
        </div>
      </section>
    )
  }
  return (
    <Places>
      <Pressable data-testid={ids.favorites.wordPlaces} aria-haspopup="dialog" onClick={menu.open}>
        {index < 0 ? label : t('study.at', { n: index + 1 + Number(original), count })}
        <Icon name="chevronDown" size={16} />
      </Pressable>
      {index >= 0 && (
        <Button testId={ids.favorites.wordOriginal} onClick={() => choose(null)}>
          {t('study.original')}
        </Button>
      )}
      <Popup phoneSheet="content" control={menu} label={label} testId={ids.favorites.wordPlaceSheet} onExited={() => setLimit(BATCH)}>
        <Head>
          <h2>{label}</h2>
          <IconButton testId={ids.favorites.wordPlaceClose} icon="close" label={t('common:action.close')} onClick={menu.close} />
        </Head>
        <Body>
          {view.incomplete && <Incomplete retry={view.retry} />}
          {original && item(v, null, index < 0)}
          {places.slice(0, limit).map((p, i) => item(encounterView(v, p), p.key, i === index))}
          {limit < places.length && (
            <Button testId={ids.favorites.wordPlaceMore} onClick={() => setLimit((n) => n + BATCH)}>
              {t('study.more')}
            </Button>
          )}
        </Body>
      </Popup>
    </Places>
  )
}
