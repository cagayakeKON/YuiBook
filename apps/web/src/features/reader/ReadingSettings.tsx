import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { setSettings, type Tap, type Turning, useSettings, ZOOM } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, fonts, role, typeSize } from '../../theme/index.ts'
import { Floating, Icon, IconButton, Segmented, Switch, Tiles } from '../../ui/index.ts'
import { setDark, useDark } from '../settings/index.ts'

const Root = styled(Floating)({
  right: 'calc(var(--panel) + max(14px,1.8vw))',
  top: 72,
  width: 340,
  maxHeight: 'calc(100dvh - 84px)',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  padding: '10px 14px',
  display: 'grid',
  gap: 10,
  '@media (max-height:480px)': { top: 60, maxHeight: 'calc(100dvh - 68px)', width: 'min(580px,calc(100vw - 24px))', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', alignItems: 'start' },
})
/** 一组设置：看得见的名字，下面是选项 */
const Group = styled('section')({
  '& > h2': { padding: '0 4px 6px', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') },
  '& > .MuiToggleButtonGroup-root:not([data-tiles])': { display: 'flex', '& > .MuiToggleButton-root': { flex: '1 1 auto', padding: '0 6px' } },
  '& > small': { display: 'block', padding: '6px 4px 0', fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant') },
})
const Size = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  height: 60,
  padding: '0 6px',
  borderRadius: corner.panel,
  background: role('surface-container'),
  '--icon-fg': role('on-surface'),
  '& > button': { width: 60, height: 48, borderRadius: corner.control, fontWeight: 600 },
  '& > u': { flex: 1, display: 'flex', alignItems: 'center', gap: 4, textDecoration: 'none', '& > i': { flex: 1, height: 6, borderRadius: corner.tick, background: role('outline-variant') }, '& > i[data-on]': { height: 18, borderRadius: corner.indicator, background: role('accent') } },
})
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, padding: '0 4px', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500 })

const TAPS: readonly Tap[] = ['onward', 'once', 'quiet']
const SIZES = Array.from({ length: ZOOM.max - ZOOM.min + 1 }, (_, i) => ZOOM.min + i)
export function ReadingSettings({ lang, tall }: { lang: Language; tall: boolean }) {
  const { t } = useTranslation('reader')
  const { zoom, bookFace, ruby, wideTurning, tallTurning, tap } = useSettings()
  const dark = useDark()
  const serif = bookFont(lang)
  const step = (d: number) => setSettings({ zoom: Math.max(ZOOM.min, Math.min(ZOOM.max, zoom + d)) })
  const letter = (font: string, size?: number): ReactNode => (
    <b aria-hidden="true" lang={lang.code} style={{ fontFamily: font, ...(size ? { fontSize: size, fontWeight: 600 } : {}) }}>
      {lang.sample}
    </b>
  )
  return (
    <Root role="dialog" aria-label={t('settings')} data-testid={ids.reader.settingsPanel}>
      <Group>
        <h2>{t('size')}</h2>
        <Size role="group" aria-label={t('size')} data-state={zoom}>
          <IconButton testId={ids.reader.smaller} glyph={letter(serif, 16)} label={t('smaller')} disabled={zoom <= ZOOM.min} onClick={() => step(-1)} />
          <u aria-hidden="true">
            {SIZES.map((size) => (
              <i key={size} data-on={size === zoom || undefined} />
            ))}
          </u>
          <IconButton testId={ids.reader.larger} glyph={letter(serif, 25)} label={t('larger')} disabled={zoom >= ZOOM.max} onClick={() => step(1)} />
        </Size>
      </Group>
      <Group>
        <h2>{t('face')}</h2>
        <Tiles
          testId={ids.reader.face}
          label={t('face')}
          value={bookFace}
          onChange={(v) => setSettings({ bookFace: v })}
          options={[
            { value: 'serif', sample: letter(serif), label: lang.font === 'mincho' ? t('mincho') : t('serif') },
            { value: 'sans', sample: letter(fonts.gothic), label: t('sans') },
          ]}
        />
      </Group>
      <Group>
        <h2>{t('paper')}</h2>
        <Tiles
          testId={ids.reader.paper}
          label={t('paper')}
          value={dark ? 'dark' : 'light'}
          onChange={(v) => setDark(v === 'dark')}
          options={[
            { value: 'light', look: 'light', sample: letter(serif), label: t('white') },
            { value: 'dark', look: 'dark', sample: letter(serif), label: t('night') },
          ]}
        />
      </Group>
      <Group>
        <h2>{t('turning')}</h2>
        <Tiles<Turning>
          testId={ids.reader.turning}
          label={t('turning')}
          value={tall ? tallTurning : wideTurning}
          onChange={(v) => setSettings(tall ? { tallTurning: v } : { wideTurning: v })}
          options={[
            { value: 'pages', sample: <Icon name="book" size={30} />, label: t('pages') },
            { value: 'scroll', sample: <Icon name="scroll" size={30} />, label: t('scroll') },
          ]}
        />
      </Group>
      <Group>
        <h2>{t('tap.label')}</h2>
        <Segmented testId={ids.reader.tap} label={t('tap.label')} value={tap} options={TAPS.map((value) => ({ value, label: t(`tap.${value}`) }))} onChange={(value) => setSettings({ tap: value })} />
        <small>{t(`tap.${tap}Hint`)}</small>
      </Group>
      {lang.readingAbove && (
        <Line>
          {t('ruby')}
          <Switch testId={ids.reader.ruby} label={t('ruby')} checked={ruby} onChange={(on) => setSettings({ ruby: on })} />
        </Line>
      )}
    </Root>
  )
}
