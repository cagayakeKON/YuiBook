import { styled } from '@mui/material/styles'
import { dreamPreview, language } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { faceOf, type Settings, setSettings, useCurrentBook, useNativeLang, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, DEFAULT_SEED, role, schemeOf, seedForThemeColor, typeSize } from '../../theme/index.ts'
import { BookText, Icon, NativePick, Pick, Pressable, toast } from '../../ui/index.ts'
import { drawLandscape } from './landscape.ts'
import { ThemeColorPicker, useThemeColorDisplay } from './ThemeColorPicker.tsx'
import { useDark } from './useDark.ts'

const Preview = styled('div')({
  position: 'relative',
  isolation: 'isolate',
  borderRadius: corner.panel,
  overflow: 'hidden',
  minHeight: 182,
  display: 'flex',
  alignItems: 'center',
  padding: '22px 5%',
  background: role('paper'),
  '& canvas': { position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: -1, background: role('primary-container') },
  '& .by': { display: 'flex', alignItems: 'center', gap: 7, color: role('primary'), fontSize: typeSize.captionSmall, fontWeight: 550 },
  '& .original': { fontSize: 'clamp(23px,3.4cqi,35px)', letterSpacing: '.05em', lineHeight: 1.45, margin: '13px 0 5px', fontWeight: 500 },
  '& rt': { fontSize: '.39em', letterSpacing: 0, fontWeight: 400 },
  '& .translation': { fontSize: typeSize.bodySmall, color: role('on-surface-variant') },
  '@container pane (max-width:735px)': { minHeight: 164 },
})
const Columns = styled('div')({
  display: 'grid',
  gridTemplateColumns: '1.12fr 1fr',
  gap: 'clamp(22px,4cqi,54px)',
  marginTop: 28,
  '& section': { minWidth: 0 },
  '& h2': { marginBottom: 16 },
  '& section+section': { borderInlineStart: '1px solid ' + role('outline-variant'), paddingInlineStart: 'clamp(22px,4cqi,54px)' },
  '@container pane (max-width:566px)': {
    gridTemplateColumns: '1fr',
    '& section+section': { borderInlineStart: 0, borderTop: '1px solid ' + role('outline-variant'), padding: '22px 0 0' },
  },
})
const Language = styled('div')({
  '&+&': { marginTop: 19, paddingTop: 19, borderTop: '1px solid ' + role('outline-variant') },
  '& > div': { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap', minHeight: 46 },
  '& b': { fontSize: typeSize.bodySmall, fontWeight: 550 },
  '& p': { marginTop: 7, color: role('on-surface-variant'), fontSize: typeSize.captionSmall, lineHeight: 1.7, textWrap: 'pretty' },
  '& .MuiInputBase-root': { background: role('paper'), borderRadius: corner.row, border: '1px solid ' + role('outline-variant'), width: 'clamp(148px,18cqi,164px)', maxWidth: '100%', fontSize: typeSize.caption },
  '& .MuiSelect-select': { whiteSpace: 'normal', textOverflow: 'clip' },
})
const Modes = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
  gap: 'clamp(8px,1.4cqi,12px)',
  '& button': { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 7, borderRadius: corner.compactControl, minWidth: 0, fontSize: typeSize.captionSmall, color: role('on-surface-variant'), fontWeight: 500, lineHeight: '20px' },
  '& .book': { width: '100%', height: 66, position: 'relative', display: 'grid', placeItems: 'center', background: role('surface-container'), borderRadius: corner.compactControl },
  '& .book>svg': { width: 74, height: 46, maxWidth: '80%' },
  '& button[aria-pressed=true]': { fontWeight: 600, color: role('primary') },
  '& button[aria-pressed=true] .book': { background: 'color-mix(in srgb,' + role('primary') + ' 6%,' + role('surface') + ')', boxShadow: 'inset 0 0 0 2px ' + role('primary') },
  '& i': { position: 'absolute', top: 5, right: 5, borderRadius: '50%', width: 17, height: 17, display: 'grid', placeItems: 'center', background: role('primary'), color: role('on-primary') },
  '@media (hover:hover)': { '& button[aria-pressed=false]:hover .book': { background: role('secondary-container') } },
})

function Landscape() {
  const ref = useRef<HTMLCanvasElement>(null)
  const { t } = useTranslation('settings')
  const native = useNativeLang()
  const night = useDark()
  const { activeColor } = useThemeColorDisplay()
  const current = useCurrentBook()
  const seed = seedForThemeColor(activeColor) ?? (current ? faceOf(current).look.seed : DEFAULT_SEED)
  const primary = schemeOf(seed).primary[0]
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const observer = new ResizeObserver(() => drawLandscape(canvas, primary, night))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [primary, night])
  return (
    <Preview data-testid={ids.settings.preview} role="group" aria-label={t('phone.previewLabel')}>
      <canvas ref={ref} />
      <div>
        <div className="by" lang="ja">
          <Icon name="book" size={16} />
          {dreamPreview.credit}
        </div>
        <BookText as="p" className="original" lang={language('ja')}>
          {dreamPreview.words.map(([word, ruby]) =>
            ruby ? (
              <ruby key={word}>
                {word}
                <rt>{ruby}</rt>
              </ruby>
            ) : (
              word
            ),
          )}
        </BookText>
        <p lang={native} className="translation" aria-live="polite">
          {dreamPreview.meanings[native]}
        </p>
      </div>
    </Preview>
  )
}

function BookMode({ mode }: { mode: Settings['theme'] }) {
  const ink = role('primary')
  const left = mode === 'dark',
    right = mode !== 'light'
  const page = (dark: boolean) => (dark ? '#20284c' : '#fff')
  const rule = (dark: boolean) => (dark ? '#c1c8e0' : '#a7aec2')
  return (
    <svg viewBox="0 0 80 48" aria-hidden="true" focusable="false" strokeLinejoin="round">
      <path fill={ink} d="M4 10 Q23 6 40 13 Q56 6 76 10 L76 43 Q57 40 43 45 Q40 47 37 45 Q21 40 4 43Z" />
      <path fill={right ? '#747c99' : '#e4e7ee'} d="M6 8 Q23 5 40 11 Q58 5 74 8 L74 41 Q54 39 40 44 Q26 39 6 41Z" />
      <path fill={page(left)} stroke={rule(left)} d="M40 10 Q24 3 8 6 L8 38 Q24 35 40 42Z" />
      <path fill={page(right)} stroke={rule(right)} d="M40 10 Q56 3 72 6 L72 38 Q56 35 40 42Z" />
      <g strokeWidth="1.3" strokeLinecap="round" fill="none">
        <path stroke={rule(left)} d="M14 14q10-1 20 2 M14 19q10-1 20 2 M14 24q10-1 20 2 M14 29q10-1 20 2" />
        <path stroke={rule(right)} d="M46 15q8-2 18-2 M46 20q8-2 18-2 M46 25q8-2 18-2 M46 30q8-2 18-2" />
      </g>
      <path fill={right ? '#a0afff' : ink} d="M57 5H63V18L60 15L57 18Z" />
    </svg>
  )
}

const modes = ['system', 'light', 'dark'] as const
export function DesktopAppearance() {
  const { t, i18n } = useTranslation(['settings', 'common'])
  const { uiLanguage, theme } = useSettings()
  const native = useNativeLang()
  const commit = <K extends 'theme' | 'themeColor' | 'uiLanguage' | 'nativeLang'>(key: K, value: Settings[K], name: string) => {
    const before = useSettings.getState()[key]
    if (value === before) return
    setSettings({ [key]: value })
    toast(t('desktop.changed', { name }), { label: t('common:action.undo'), run: () => setSettings({ [key]: before }) })
  }
  const current = uiLanguages.find((l) => l.code === i18n.language)?.name ?? i18n.language
  return (
    <>
      <Landscape />
      <Columns>
        <section>
          <h2>{t('theme')}</h2>
          <Modes role="group" aria-label={t('theme')}>
            {modes.map((mode, i) => (
              <Pressable
                key={mode}
                data-testid={ids.settings.theme}
                data-id={mode}
                aria-pressed={theme === mode}
                onClick={() => commit('theme', mode, t('theme'))}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                  event.preventDefault()
                  const next = (i + (event.key === 'ArrowRight' ? 1 : 2)) % modes.length
                  const button = event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined
                  button?.focus()
                  button?.click()
                }}
              >
                <span className="book">
                  <BookMode mode={mode} />
                  {theme === mode && (
                    <i>
                      <Icon name="check" size={13} />
                    </i>
                  )}
                </span>
                {t(mode === 'system' ? 'followSystem' : mode)}
              </Pressable>
            ))}
          </Modes>
          <ThemeColorPicker desktop={(value) => commit('themeColor', value, t('themeColor.label'))} />
        </section>
        <section>
          <h2>{t('desktop.languages')}</h2>
          <Language>
            <div>
              <b>{t('language')}</b>
              <Pick
                testId={ids.settings.language}
                label={t('language')}
                value={uiLanguage ?? 'system'}
                onChange={(v) => commit('uiLanguage', v === 'system' ? null : v, t('language'))}
                groups={[{ options: [{ value: 'system', label: t('followSystem') }, ...uiLanguages.map((l) => ({ value: l.code, label: l.name }))] }]}
              />
            </div>
            <p>{uiLanguage ? t('phone.languageHint') : t('desktop.appHint', { language: current })}</p>
          </Language>
          <Language>
            <div>
              <b>{t('phone.explainLabel')}</b>
              <NativePick testId={ids.settings.nativeLanguage} label={t('nativeLanguage')} value={native} onChange={(code) => commit('nativeLang', code, t('phone.explainLabel'))} />
            </div>
            <p>{t('desktop.nativeHint')}</p>
          </Language>
        </section>
      </Columns>
    </>
  )
}
