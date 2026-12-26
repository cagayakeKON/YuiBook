import { styled } from '@mui/material/styles'
import { language, type NativeCode, readingPreview } from '@yuibook/languages'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../../testids.ts'
import { role, typeSize } from '../../../theme/index.ts'
import { BookText } from '../../../ui/index.ts'
import { PhoneIcon } from './icons.tsx'

/**
 * 阅读预览插画区：浅色为暖日落与飞鸟，深色为月夜与星光。
 * 色彩由当前书籍主题角色派生，文字固定在左侧柔和遮罩之上，确保高对比度可读。
 */
const SceneRoot = styled('div')({
  isolation: 'isolate',
  position: 'relative',
  padding: '17px 18px',
  overflow: 'hidden',
  minHeight: 125,
  display: 'grid',
  alignContent: 'center',
  color: `light-dark(${role('on-primary-container')}, ${role('on-hero')})`,
  '--veil': `light-dark(color-mix(in srgb, ${role('primary-container')} 82%, ${role('paper')}), color-mix(in srgb, ${role('hero')} 86%, ${role('surface')}))`,
  '--sky1': `light-dark(color-mix(in srgb, ${role('primary-container')} 72%, ${role('primary')} 18%), color-mix(in srgb, ${role('hero')} 76%, ${role('surface')}))`,
  '--sky2': `light-dark(color-mix(in srgb, #ffdfd2 78%, ${role('primary-container')}), color-mix(in srgb, ${role('hero-2')} 68%, ${role('primary')}))`,
  '--sea': `light-dark(color-mix(in srgb, ${role('primary')} 42%, ${role('paper')}), color-mix(in srgb, ${role('hero')} 90%, ${role('primary')}))`,
  '--sun1': 'light-dark(#ffad78, #fffbd6)',
  '--sun2': `light-dark(#ff5578, color-mix(in srgb, #fff4e6 55%, ${role('primary')}))`,
  '--glow': `light-dark(#ffe8b6, color-mix(in srgb, ${role('primary')} 85%, #ffffff))`,
  '--lake1': `light-dark(color-mix(in srgb, #f4b8c8 62%, ${role('primary-container')}), color-mix(in srgb, ${role('hero-2')} 62%, ${role('primary')}))`,
  '--lake2': `light-dark(color-mix(in srgb, ${role('primary')} 62%, ${role('paper')}), color-mix(in srgb, ${role('hero')} 88%, ${role('surface')}))`,
  '--hill1': `light-dark(color-mix(in srgb, ${role('primary')} 32%, ${role('paper')}), color-mix(in srgb, ${role('hero-2')} 76%, ${role('primary')}))`,
  '--hill2': `light-dark(color-mix(in srgb, ${role('primary')} 52%, ${role('paper')}), color-mix(in srgb, ${role('hero-2')} 92%, ${role('surface')}))`,
  '--hill3': `light-dark(color-mix(in srgb, ${role('primary')} 72%, ${role('paper')}), color-mix(in srgb, ${role('hero')} 95%, ${role('primary')}))`,
  '--near': `light-dark(color-mix(in srgb, ${role('hero')} 74%, ${role('primary')}), color-mix(in srgb, ${role('hero')} 58%, ${role('surface')}))`,
  '--shine': `light-dark(#fff0d3, color-mix(in srgb, #ffffff 68%, ${role('primary')}))`,
  '--birds': `light-dark(color-mix(in srgb, ${role('hero')} 70%, ${role('primary')}), transparent)`,
  '--stars': 'light-dark(transparent, #fff5db)',
  background: 'var(--veil)',
  '@media (max-width: 362px)': {
    paddingInline: 14,
  },
})

const Artwork = styled('svg')({
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  zIndex: -1,
  pointerEvents: 'none',
})

const Eyebrow = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginBottom: 7,
  fontSize: typeSize.labelSmall,
  lineHeight: '16px',
  fontWeight: 550,
  letterSpacing: '.04em',
  color: `light-dark(${role('primary')}, color-mix(in srgb, ${role('primary')} 72%, ${role('on-hero')}))`,
})

const OriginalWrap = styled('div')({
  '& > p': {
    fontSize: typeSize.title,
    lineHeight: 1.45,
    fontWeight: 500,
    letterSpacing: '.02em',
    maxWidth: '72%',
    overflowWrap: 'anywhere',
  },
})

const Meaning = styled('p')({
  fontSize: typeSize.caption,
  lineHeight: '21px',
  fontWeight: 400,
  marginTop: 3,
  maxWidth: '70%',
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  '@media (prefers-reduced-motion: no-preference)': {
    animation: 'phone-meaning-in .22s ease-out',
  },
  '@keyframes phone-meaning-in': {
    from: { opacity: 0.45 },
    to: { opacity: 1 },
  },
})

export function ReadingScene({ native }: { native: NativeCode }) {
  const { t } = useTranslation('settings')
  const uid = useId().replace(/:/g, '')
  const dawn = `${uid}-dawn`
  const fade = `${uid}-fade`
  const water = `${uid}-water`
  const sun = `${uid}-sun`
  const glow = `${uid}-glow`
  const pine = `${uid}-pine`

  return (
    <SceneRoot data-testid={ids.settings.preview}>
      <Artwork aria-hidden="true" focusable="false" viewBox="0 0 362 129" preserveAspectRatio="none">
        <defs>
          <linearGradient id={dawn} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop stopColor="var(--sky1)" />
            <stop offset=".62" stopColor="var(--sky2)" />
            <stop offset="1" stopColor="var(--sea)" />
          </linearGradient>
          <linearGradient id={fade}>
            <stop stopColor="var(--veil)" />
            <stop offset=".30" stopColor="var(--veil)" stopOpacity=".94" />
            <stop offset=".53" stopColor="var(--veil)" stopOpacity=".48" />
            <stop offset=".78" stopColor="var(--veil)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={water} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--lake1)" />
            <stop offset="1" stopColor="var(--lake2)" />
          </linearGradient>
          <linearGradient id={sun} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--sun1)" />
            <stop offset="1" stopColor="var(--sun2)" />
          </linearGradient>
          <radialGradient id={glow}>
            <stop stopColor="var(--glow)" stopOpacity=".75" />
            <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path fill={`url(#${dawn})`} d="M0 0H362V129H0Z" />
        <ellipse cx="275" cy="61" rx="101" ry="78" fill={`url(#${glow})`} />
        <g fill="var(--stars)">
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
        <circle cx="275" cy="54" r="24" fill={`url(#${sun})`} />
        <path d="M0 71Q82 41 132 58T210 73Q229 62 249 70T287 73Q317 58 334 65L362 52V129H0Z" fill="var(--hill1)" />
        <path d="M20 68Q114 40 201 75Q215 80 254 83H319L362 70V121H20Z" fill="var(--hill2)" />
        <path d="M278 85Q307 79 331 62T362 50V111H278Z" fill="var(--hill3)" />
        <path fill={`url(#${water})`} d="M0 83H362V129H0Z" />
        <g stroke="var(--shine)" strokeWidth="1.4" strokeLinecap="round">
          <path d="M253 85h41m-36 2.7h27m5 0h9m-30 3h18m-29 0h6m3 3h15m6 0h4m-30 3h19m-11 3h12m5 0h3m-24 4h9m4 0h6m-13 3h3m0 4h9m-12 6h4" />
        </g>
        <path opacity=".65" stroke="var(--hill2)" strokeLinecap="round" d="M178 88h58m5 0h9m-24 7h28m40-4h40m-27 5h34m-124 13h37m29 3h15m-46 8h28" />
        <path fill="var(--hill3)" d="M0 71L173 82 223 96 244 100 203 102 259 129H0Z" />
        <path fill="var(--near)" d="M362 76Q340 82 325 92L310 95 336 97Q324 99 321 103L337 104Q318 106 308 114L290 119 314 120 286 129H362Z" />
        <g fill="var(--near)">
          <path id={pine} d="M0 1l-1-8-6 1 4-5-3 1 4-5-3 1 4-6-2 1 3-10 4 10-3-1 4 7-3-1 4 5-3-1 5 6-7-2v8Z" />
          <use href={`#${pine}`} transform="translate(347 86) scale(1.12 1.5)" />
          <use href={`#${pine}`} transform="translate(336 89) scale(.76 1.04)" />
          <use href={`#${pine}`} transform="translate(358 82) scale(.8 1.19)" />
          <use href={`#${pine}`} transform="translate(329 92) scale(.48 .68)" />
        </g>
        <path fill={`url(#${fade})`} d="M0 0H362V129H0Z" />
        <path stroke="var(--birds)" strokeWidth="1.35" strokeLinecap="round" fill="none" d="M212 43q5-1 8 4 2-6 8-7m-32-9q4 0 6 3 1-4 5-5" />
      </Artwork>
      <Eyebrow>
        <PhoneIcon name="book" size={16} />
        <span>{t('phone.previewLabel')}</span>
      </Eyebrow>
      <OriginalWrap>
        <BookText as="p" lang={language('ja')}>
          {readingPreview.original}
        </BookText>
      </OriginalWrap>
      <Meaning key={native} lang={native} aria-live="polite">
        {readingPreview.meanings[native]}
      </Meaning>
    </SceneRoot>
  )
}
