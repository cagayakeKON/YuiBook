import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { type CSSProperties, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allFavorites, brief, type FavoriteView, faceOf, interleave, useData, useSettings } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, heroSurface, radius, role, seedForThemeColor, typeSize } from '../../theme/index.ts'
import { BookText, Button, faceStyle, IconButton, IndexList, IndexRow, Pressable, Seal, Section, SectionHead, useThemeColorPreview } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { useOpenResult } from '../lookup/index.ts'
import { clipOf, playClip } from '../player/index.ts'
import { setShelf, useShelf } from './store.ts'

const Layout = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 24,
  '& > ul': { display: 'grid', gridAutoRows: '1fr', alignContent: 'stretch' },
  [theme.containerQueries('page').up(860)]: { gridTemplateColumns: 'minmax(0,1.55fr) minmax(0,1fr)', gap: 40 },
}))
/** 收藏的句子一次只放一句，放大到能慢慢读 */
const Card = styled('article')(({ theme }) => ({
  ...heroSurface,
  borderRadius: radius.outer,
  padding: '16px 20px 20px',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 360,
  height: '100%',
  transition: 'background-color .4s',
  [theme.containerQueries('page').up(620)]: { padding: '20px 24px 24px 32px' },
  [theme.containerQueries('page').up(860)]: { minHeight: 400 },
}))
const Top = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  '& > span': { flex: 1, fontWeight: 500, fontSize: typeSize.bodySmall, ...ellipsis },
  '& > small': { flex: 'none', whiteSpace: 'nowrap', fontSize: typeSize.caption, fontVariantNumeric: 'tabular-nums', marginRight: 4, opacity: 0.86 },
  '& > button': { margin: '0 -4px' },
})
const Quote = styled(Pressable)(({ theme }) => ({
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  padding: '20px 0',
  borderRadius: radius.field,
  backgroundImage: 'none',
  overflow: 'hidden',
  '& > q': { fontWeight: 500, fontSize: 'clamp(22px,calc(236cqi/var(--len)),40px)', lineHeight: 1.75, lineBreak: 'strict', textWrap: 'pretty', paddingLeft: '.02em', '&[data-loose]': { lineHeight: 1.5 } },
  '& mark': { color: role('accent') },
  [theme.containerQueries('page').up(620)]: { padding: '24px 8px 24px 0' },
  [theme.containerQueries('page').up(860)]: { '& > q': { fontSize: 'clamp(24px,calc(150cqi/var(--len)),44px)' } },
}))
const Bottom = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  '& > p': { flex: 1, fontSize: typeSize.body, lineHeight: '26px' },
  '& b': { fontSize: typeSize.titleSmall, fontWeight: 600, marginRight: 10 },
  '& p > span': { fontSize: typeSize.bodySmall, marginRight: 12, opacity: 0.86 },
})

const PaperQuote = styled('article')({
  paddingBlock: 14,
  borderBlock: `1px solid color-mix(in srgb, ${role('outline-variant')} 58%, transparent)`,
  '& h2': { fontSize: typeSize.body, marginRight: 'auto' },
  '& q mark': { backgroundColor: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.joint, padding: '2px 0' },
  '& button > q': { display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontSize: typeSize.bodyLarge, lineHeight: 1.7 },
  '& small': { display: 'block', fontSize: typeSize.labelSmall, lineHeight: 1.6, color: role('on-surface-variant'), marginTop: 6 },
})
function QuoteCard({ list, phone }: { list: FavoriteView[]; phone: boolean }) {
  const { t } = useTranslation(['shelf', 'favorites'])
  const go = useGo()
  const open = useOpenResult()
  const card = useRef<HTMLElement>(null)
  const [translated, toggle] = useState(false)
  const quote = useShelf((s) => s.quote)
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const fixedColor = seedForThemeColor(previewColor ?? themeColor) !== null
  const n = ((quote % list.length) + list.length) % list.length
  const v = list[n]
  if (!v) return null
  const lang = language(v.lang)
  const turn = (d: number) => {
    setShelf({ quote: n + d })
    if (!prefersReducedMotion())
      card.current?.querySelector('q')?.animate(
        [
          { opacity: 0, transform: `translateX(${d * 24}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, easing: 'cubic-bezier(.2,0,0,1)' },
      )
  }
  const { place } = v
  const back = () => place && go(paths.read(place.book.id), { state: { sentenceId: place.book.sentences[place.index]?.id } })
  const hear = () => playClip(place ? clipOf(place.book, place.index) : { lang: v.lang, text: v.sentence })
  const translate = v.translation && <IconButton testId={ids.shelf.quoteTranslation} icon="translate" label={t(translated ? 'hideTranslation' : 'showTranslation')} pressed={translated} onClick={() => toggle(!translated)} />
  const from = v.bookTitle || (v.record.source.from === 'own' ? t('fromOwn') : t('fromLookup'))
  const arrows = (
    <>
      <IconButton testId={ids.shelf.quotePrevious} icon="chevronLeft" label={t('previousSaved')} onClick={() => turn(-1)} />
      <IconButton testId={ids.shelf.quoteNext} icon="chevronRight" label={t('nextSaved')} onClick={() => turn(1)} />
    </>
  )
  if (phone)
    return (
      <PaperQuote ref={card} data-testid={ids.shelf.quote} data-id={v.id} data-anchor="saved">
        <Top>
          <h2>{t('favoritesTitle')}</h2>
          <small>
            {n + 1} / {list.length}
          </small>
          <IconButton testId={ids.shelf.quotePlay} icon="headphones" label={t('listenSaved')} onClick={hear} />
          {arrows}
        </Top>
        <Quote data-testid={ids.shelf.quoteText} style={{ display: 'block', width: '100%', padding: '8px 0' }} onClick={() => (place ? go(paths.read(place.book.id), { state: { sentenceId: place.book.sentences[place.index]?.id } }) : open({ type: 'favorite', id: v.id }))}>
          <BookText as="q" lang={lang}>
            <InlineText place={v.place} parts={v.line} />
          </BookText>
          <small>
            {v.record.sample && t('sample') + ' · '}
            {from} · {v.kind !== 'sentence' && [v.text, v.reading].filter(Boolean).join(' ') + ' · '}
            {v.meaning}
          </small>
        </Quote>
        {translated && v.translation && (
          <p>
            <InlineText place={v.place} translated text={v.translation} />
          </p>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
          {translate}
          <Button iconEnd="chevronRight" testId={ids.shelf.quoteDetails} onClick={() => open({ type: 'favorite', id: v.id })}>
            {t('favoritesTitle')}
          </Button>
        </div>
      </PaperQuote>
    )
  return (
    <Card ref={card} data-testid={ids.shelf.quote} data-id={v.id} data-anchor="saved" style={!fixedColor && v.book ? faceStyle(faceOf(v.book)) : undefined}>
      <Top>
        {v.book && <Seal face={faceOf(v.book)} size={32} />}
        <span>
          {v.record.sample && `${t('sample')} · `}
          {v.bookTitle ? <BookText lang={lang}>{from}</BookText> : from}
        </span>
        <small>
          {n + 1} / {list.length}
        </small>
        {arrows}
      </Top>
      <Quote data-testid={ids.shelf.quoteText} style={{ '--len': Math.max(2, lang.width(v.sentence)).toFixed(1) } as CSSProperties} onClick={() => open({ type: 'favorite', id: v.id })}>
        <BookText as="q" lang={lang} data-loose={lang.justify ? undefined : ''}>
          <InlineText place={v.place} parts={v.line} />
        </BookText>
      </Quote>
      {translated && v.translation && (
        <p>
          <InlineText place={v.place} translated text={v.translation} />
        </p>
      )}
      <Bottom>
        <p>
          {v.kind !== 'sentence' && (
            <>
              <BookText as="b" lang={lang}>
                {v.text}
              </BookText>
              {v.reading && v.reading !== v.text && <BookText lang={lang}>{v.reading}</BookText>}
            </>
          )}
          {v.meaning}
        </p>
        {translate}
        {place && <IconButton testId={ids.shelf.quoteBook} icon="book" label={t('resumeHere')} onClick={back} />}
        <IconButton testId={ids.shelf.quotePlay} icon="play" size="large" tone="accent" label={t('listenSaved')} onClick={hear} />
      </Bottom>
    </Card>
  )
}

/** 书架下面的收藏：一句放大的原句，旁边几个最近收藏的词 */
export function SavedSection({ phone = false }: { phone?: boolean }) {
  const { t } = useTranslation(['shelf', 'favorites'])
  const go = useGo()
  const open = useOpenResult()
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const { quotes, words, total, samples } = useMemo(() => {
    const all = allFavorites({ library, records })
    const seen = new Set<string>()
    const group = (v: FavoriteView) => v.book?.id ?? v.record.source.from
    return {
      total: all.length,
      samples: all.filter((x) => x.record.sample).length,
      quotes: interleave(
        all.filter((v) => v.sentence && !seen.has(v.sentence) && seen.add(v.sentence)),
        group,
      ).slice(0, 9),
      words: interleave(
        all.filter((v) => v.kind === 'word'),
        group,
      ).slice(0, 7),
    }
  }, [library, records])
  if (!quotes.length) return null
  return (
    <Section>
      {phone && <QuoteCard list={quotes} phone />}
      <SectionHead>
        <h2>{t('saved')}</h2>
        {samples > 0 && samples < total && <small>{t('favorites:samples', { count: samples })}</small>}
        <Button testId={ids.shelf.allFavorites} iconEnd="chevronRight" onClick={() => go(paths.favorites)} edge="end">
          {t('savedAll', { count: total })}
        </Button>
      </SectionHead>
      <Layout>
        {!phone && <QuoteCard list={quotes} phone={false} />}
        {words.length > 0 && (
          <IndexList>
            {words.map((v) => (
              <li key={v.id}>
                <IndexRow look="word" data-testid={ids.shelf.word} data-id={v.id} onClick={() => open({ type: 'favorite', id: v.id })}>
                  <BookText as="b" lang={v.lang}>
                    {v.text}
                  </BookText>
                  <BookText as="small" lang={v.lang}>
                    {v.reading !== v.text ? v.reading : ''}
                  </BookText>
                  <span>{brief(v.meaning)}</span>
                  {v.book ? <Seal face={faceOf(v.book)} /> : <i />}
                </IndexRow>
              </li>
            ))}
          </IndexList>
        )}
      </Layout>
    </Section>
  )
}
