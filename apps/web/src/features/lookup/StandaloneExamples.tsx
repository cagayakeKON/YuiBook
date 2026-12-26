import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { type LookupResult, wordClass } from '@yuibook/shared'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { joinPunctuation, markText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, lineClamp, role, typeSize, wordColors } from '../../theme/index.ts'
import { BookText, Icon, Marked, Pressable } from '../../ui/index.ts'
import { useExamples } from './examples.ts'
import { lookup } from './store.ts'

const Section = styled('section')({
  marginTop: 18,
})
const Head = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  minHeight: 40,
  margin: '0 2px 6px',
  '& > h2': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 600, color: role('on-surface') },
  '& > small': { fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') },
})
const Card = styled('div')({
  background: role('paper'),
  borderRadius: corner.surface,
  overflow: 'hidden',
})
/** 首个风景插画词条：随明暗外观和当前书主题变色，左侧柔和淡出以保证文字清晰可读 */
const Feature = styled(Pressable)({
  position: 'relative',
  isolation: 'isolate',
  overflow: 'hidden',
  width: '100%',
  minHeight: 126,
  padding: '16px 18px',
  borderRadius: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  background: role('primary-container'),
  color: role('on-primary-container'),
  '& > svg': {
    position: 'absolute',
    top: 0,
    right: 0,
    height: '100%',
    width: 'auto',
    aspectRatio: '362 / 129',
    maxWidth: 'none',
    zIndex: -1,
    pointerEvents: 'none',
  },
  '& > .reading': {
    fontSize: typeSize.labelSmall,
    lineHeight: '18px',
    letterSpacing: '.14em',
    color: 'inherit',
    opacity: 0.9,
  },
  '& > .headword': {
    fontSize: typeSize.headingLarge,
    lineHeight: '42px',
    fontWeight: 600,
    letterSpacing: '.04em',
    maxWidth: '78%',
  },
  '& > .meaning': {
    marginTop: 4,
    fontSize: typeSize.caption,
    lineHeight: '21px',
    fontWeight: 500,
    maxWidth: '72%',
  },
  '& > .sentence': {
    display: 'none',
    marginTop: 12,
    fontSize: typeSize.bodyLarge,
    lineHeight: '26px',
    fontWeight: 500,
    maxWidth: '72%',
    '& mark': { fontWeight: 700, color: role('primary'), background: 'none' },
  },
  '@container lookup-main (min-width: 500px)': {
    minHeight: 158,
    padding: '20px 24px',
    '& > .headword': { fontSize: typeSize.display, lineHeight: '48px' },
    '& > .meaning': { fontSize: typeSize.bodySmall },
    '& > .sentence': { display: 'block' },
  },
})
const CompactRow = styled(Pressable)({
  position: 'relative',
  width: '100%',
  minHeight: 58,
  padding: '13px 14px 13px 16px',
  borderRadius: 0,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  color: role('on-surface'),
  '&::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    background: role('outline-variant'),
    opacity: 0.72,
  },
  '& > .kind': {
    flex: 'none',
    fontSize: typeSize.labelSmall,
    lineHeight: '18px',
    fontWeight: 500,
    color: role('primary'),
    minWidth: '2.6em',
  },
  '& > .body': {
    flex: 1,
    minWidth: 0,
  },
  '& .title': {
    display: 'block',
    fontSize: typeSize.bodyLarge,
    lineHeight: 1.45,
    fontWeight: 600,
    ...lineClamp(2),
  },
  '& .sub': {
    ...lineClamp(1),
    display: 'none',
    marginTop: 3,
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    color: role('on-surface-variant'),
  },
  '& > svg': { flex: 'none', color: role('on-surface-variant') },
  '&:first-child::before': { display: 'none' },
  '& .reading': { marginLeft: 12, fontSize: typeSize.captionSmall, fontWeight: 400, color: role('on-surface-variant') },
  '@container lookup-main (min-width: 500px)': {
    minHeight: 78,
    padding: '15px 18px 15px 22px',
    gap: 16,
    '& > .kind': { fontSize: typeSize.captionSmall },
    '& .title': { fontSize: typeSize.subtitle },
    '& .sub': { display: '-webkit-box' },
  },
})
const ColoredToken = styled('span')({
  ...wordColors(),
  color: `var(--word, ${role('on-surface')})`,
})

const Landscape = styled('svg')({
  '--art-sky1': `light-dark(color-mix(in srgb, ${role('primary-container')} 85%, #d6cff6), color-mix(in srgb, ${role('hero')} 88%, #1e1c42))`,
  '--art-sky2': `light-dark(color-mix(in srgb, ${role('accent')} 26%, #ffe3d6), color-mix(in srgb, ${role('primary')} 42%, ${role('hero')}))`,
  '--art-sea': `light-dark(color-mix(in srgb, ${role('primary')} 34%, ${role('primary-container')}), color-mix(in srgb, ${role('hero')} 76%, #2a2852))`,
  '--art-veil': role('primary-container'),
  '--art-sun1': `light-dark(color-mix(in srgb, ${role('accent')} 65%, #ffad78), #fffbd6)`,
  '--art-sun2': `light-dark(color-mix(in srgb, ${role('accent')} 55%, #ff637c), color-mix(in srgb, ${role('primary')} 45%, #f5e6ff))`,
  '--art-glow': `light-dark(color-mix(in srgb, ${role('accent')} 40%, #ffe8b6), color-mix(in srgb, ${role('primary')} 65%, #ada2ff))`,
  '--art-lake1': `light-dark(color-mix(in srgb, ${role('accent')} 22%, #e6bad1), color-mix(in srgb, ${role('primary')} 38%, ${role('hero-2')}))`,
  '--art-lake2': `light-dark(color-mix(in srgb, ${role('primary')} 48%, ${role('primary-container')}), color-mix(in srgb, ${role('hero')} 92%, #1d1a3d))`,
  '--art-hill1': `light-dark(color-mix(in srgb, ${role('primary')} 34%, ${role('paper')}), color-mix(in srgb, ${role('primary')} 34%, ${role('hero')}))`,
  '--art-hill2': `light-dark(color-mix(in srgb, ${role('primary')} 52%, ${role('paper')}), color-mix(in srgb, ${role('hero-2')} 76%, ${role('hero')}))`,
  '--art-hill3': `light-dark(color-mix(in srgb, ${role('primary')} 72%, ${role('hero')}), color-mix(in srgb, ${role('hero')} 90%, #161430))`,
  '--art-near': `light-dark(${role('hero')}, color-mix(in srgb, ${role('hero')} 65%, #0d0c1e))`,
  '--art-shine': `light-dark(#fff0d3, #efe0ff)`,
  '--art-birds': `light-dark(${role('hero')}, transparent)`,
  '--art-stars': `light-dark(transparent, #fff5db)`,
})

export function LandscapeArt() {
  const id = useId().replace(/:/g, '')
  return (
    <Landscape aria-hidden="true" viewBox="0 0 362 129" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`${id}d`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop stopColor="var(--art-sky1)" />
          <stop offset=".62" stopColor="var(--art-sky2)" />
          <stop offset="1" stopColor="var(--art-sea)" />
        </linearGradient>
        <linearGradient id={`${id}f`}>
          <stop stopColor="var(--art-veil)" />
          <stop offset=".42" stopColor="var(--art-veil)" stopOpacity=".96" />
          <stop offset=".64" stopColor="var(--art-veil)" stopOpacity=".52" />
          <stop offset=".84" stopColor="var(--art-veil)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--art-lake1)" />
          <stop offset="1" stopColor="var(--art-lake2)" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--art-sun1)" />
          <stop offset="1" stopColor="var(--art-sun2)" />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop stopColor="var(--art-glow)" stopOpacity=".75" />
          <stop offset="1" stopColor="var(--art-glow)" stopOpacity="0" />
        </radialGradient>
        <path id={`${id}p`} d="M0 1l-1-8-6 1 4-5-3 1 4-5-3 1 4-6-2 1 3-10 4 10-3-1 4 7-3-1 4 5-3-1 5 6-7-2v8Z" />
      </defs>
      <path fill={`url(#${id}d)`} d="M0 0H362V129H0Z" />
      <ellipse cx="275" cy="61" rx="101" ry="78" fill={`url(#${id}g)`} />
      <g fill="var(--art-stars)">
        <circle cx="210" cy="32" r="1" />
        <circle cx="231" cy="12" r=".9" />
        <circle cx="340" cy="41" r="1.1" />
        <circle cx="309" cy="27" r="1.1" />
        <circle cx="187" cy="15" r="1.1" />
        <circle cx="326" cy="12" r=".8" />
        <circle cx="246" cy="26" r=".7" />
        <circle cx="221" cy="57" r=".7" />
        <path d="M318 33l1 3.4 3 1-3 1-1 3.4-1-3.4-3-1 3-1Z" />
      </g>
      <circle cx="275" cy="54" r="24" fill={`url(#${id}s)`} />
      <path d="M0 71Q82 41 132 58T210 73Q229 62 249 70T287 73Q317 58 334 65L362 52V129H0Z" fill="var(--art-hill1)" />
      <path d="M20 68Q114 40 201 75Q215 80 254 83H319L362 70V121H20Z" fill="var(--art-hill2)" />
      <path d="M278 85Q307 79 331 62T362 50V111H278Z" fill="var(--art-hill3)" />
      <path fill={`url(#${id}w)`} d="M0 83H362V129H0Z" />
      <g stroke="var(--art-shine)" strokeWidth="1.4" strokeLinecap="round">
        <path d="M253 85h41m-36 2.7h27m5 0h9m-30 3h18m-29 0h6m3 3h15m6 0h4m-30 3h19m-11 3h12m5 0h3m-24 4h9m4 0h6m-13 3h3m0 4h9m-12 6h4" />
      </g>
      <path opacity=".65" stroke="var(--art-hill2)" strokeLinecap="round" d="M178 88h58m5 0h9m-24 7h28m40-4h40m-27 5h34m-124 13h37m29 3h15m-46 8h28" />
      <path fill="var(--art-hill3)" d="M0 71L173 82 223 96 244 100 203 102 259 129H0Z" />
      <path fill="var(--art-near)" d="M362 76Q340 82 325 92L310 95 336 97Q324 99 321 103L337 104Q318 106 308 114L290 119 314 120 286 129H362Z" />
      <g fill="var(--art-near)">
        <use href={`#${id}p`} transform="translate(347 86) scale(1.12 1.5)" />
        <use href={`#${id}p`} transform="translate(336 89) scale(.76 1.04)" />
        <use href={`#${id}p`} transform="translate(358 82) scale(.8 1.19)" />
        <use href={`#${id}p`} transform="translate(329 92) scale(.48 .68)" />
      </g>
      <path fill={`url(#${id}f)`} d="M0 0H362V129H0Z" />
      <path stroke="var(--art-birds)" strokeWidth="1.35" strokeLinecap="round" fill="none" d="M212 43q5-1 8 4 2-6 8-7m-32-9q4 0 6 3 1-4 5-5" />
    </Landscape>
  )
}

function ExampleRowTitle({ r }: { r: LookupResult }) {
  if (r.kind === 'word') {
    return (
      <BookText as="span" className="title" lang={r.lang}>
        <ColoredToken data-class={wordClass(r)}>{r.query}</ColoredToken>
        {r.reading && <span className="reading">{r.reading}</span>}
      </BookText>
    )
  }
  if (r.kind === 'image') {
    const headline =
      r.lines
        .slice(0, 2)
        .map((l) => l.text)
        .join('') || r.query
    return (
      <BookText as="span" className="title" lang={r.lang}>
        {headline}
      </BookText>
    )
  }
  const parts = joinPunctuation(r.parts)
  if (!parts.length)
    return (
      <BookText as="span" className="title" lang={r.lang}>
        {r.query}
      </BookText>
    )
  const spaced = Boolean(language(r.lang).space)
  return (
    <BookText as="span" className="title" lang={r.lang}>
      {parts.map((p, i) => {
        const cls = wordClass(p)
        const sep = spaced && i > 0 ? ' ' : ''
        return (
          <span key={p.n}>
            {sep}
            {cls ? (
              <ColoredToken data-class={cls}>
                {p.before}
                {p.text}
                {p.after}
              </ColoredToken>
            ) : (
              `${p.before}${p.text}${p.after}`
            )}
          </span>
        )
      })}
    </BookText>
  )
}

/** 桌面扉页已有插画，四种示例都排成普通行。其余布局保留首词插画。 */
export function StandaloneExamples({ native, desktopHome = false }: { native: string; desktopHome?: boolean }) {
  const { t } = useTranslation(['lookup', 'common'])
  const list = useExamples(native)
  if (!list.length) return null
  const word = desktopHome ? undefined : (list.find((r) => r.kind === 'word') ?? list[0])
  const rest = word ? list.filter((r) => r !== word) : list
  const sampleSentence = word?.senses[0]?.text
  const kindLabel = (kind: LookupResult['kind']) => (kind === 'word' || kind === 'grammar' ? t(`common:kind.${kind}`) : t(`examples.kind.${kind}`))
  return (
    <Section>
      <Head>
        <h2>{t('examples.heading')}</h2>
        <small>{t('examples.ready')}</small>
      </Head>
      <Card>
        {word && (
          <Feature data-testid={ids.lookup.example} data-id={word.kind} onClick={() => lookup.open({ type: 'free', result: word })}>
            <LandscapeArt />
            {word.reading && (
              <BookText as="span" className="reading" lang={word.lang}>
                {word.reading}
              </BookText>
            )}
            <BookText as="span" className="headword" lang={word.lang}>
              {word.query}
            </BookText>
            <span className="meaning">{word.meaning}</span>
            {sampleSentence && (
              <BookText as="span" className="sentence" lang={word.lang}>
                <Marked parts={markText(sampleSentence, word.query)} />
              </BookText>
            )}
          </Feature>
        )}
        {rest.map((r) => (
          <CompactRow key={r.query} data-testid={ids.lookup.example} data-id={r.kind} onClick={() => lookup.open({ type: 'free', result: r })}>
            <span className="kind">{kindLabel(r.kind)}</span>
            <span className="body">
              <ExampleRowTitle r={r} />
              <span className="sub">{r.meaning}</span>
            </span>
            <Icon name="chevronRight" size={16} />
          </CompactRow>
        ))}
      </Card>
    </Section>
  )
}
