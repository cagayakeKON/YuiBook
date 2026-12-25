import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { setSettings, type Tap, type Turning, useSettings, ZOOM } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, ellipsis, fonts, role, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, Floating, Icon, IconButton, Segmented, Switch, TextInput, Tiles } from '../../ui/index.ts'
import { setDark, useDark } from '../settings/index.ts'
import { reader } from './store.ts'

const Root = styled(Floating)({
  right: 'min(calc(var(--panel) + 14px),calc(100vw - 364px))',
  top: 72,
  width: 'min(352px,calc(100vw - 24px))',
  maxHeight: 'calc(100dvh - 84px)',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  overscrollBehavior: 'contain',
  padding: '0 14px 12px',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: 10,
  // 通用开关的透明输入框会随滑块平移。此处固定在 52 × 44 的开关区域内，避免撑宽窄屏面板。
  '& .MuiSwitch-root .MuiSwitch-switchBase input': { left: -8, width: 52 },
  '& .MuiSwitch-root .MuiSwitch-switchBase.Mui-checked input': { left: -24 },
  '@media (max-width:519px)': { top: 'auto', bottom: 0, left: 8, right: 8, width: 'auto', maxHeight: 'calc(100dvh - 72px)', padding: `0 12px calc(12px + ${SAFE_BOTTOM})`, borderRadius: `${corner.surface}px ${corner.surface}px 0 0` },
  '@media (max-height:480px) and (min-width:520px)': { top: 60, maxHeight: 'calc(100dvh - 68px)' },
})
const Head = styled('div')({ position: 'sticky', zIndex: 2, top: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'inherit', padding: '6px 0', fontWeight: 600, fontSize: typeSize.bodyLarge })
/** 一组设置：看得见的名字，下面是选项 */
const Group = styled('section')({
  '& > h2': { padding: '0 4px 6px', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') },
  minWidth: 0,
  '& > .MuiToggleButtonGroup-root:not([data-tiles])': { display: 'flex', overflow: 'visible', '& > .MuiToggleButton-root': { flex: '1 1 auto', whiteSpace: 'normal', lineHeight: '18px', height: 'auto', minHeight: 40, padding: '2px 5px' } },
  '&& > .sentence-actions.MuiToggleButtonGroup-root:not([data-tiles])': {
    display: 'grid',
    gridTemplateColumns: 'repeat(6,minmax(0,1fr))',
    borderRadius: corner.panel,
    gap: 4,
    '& > .MuiToggleButton-root': { gridColumn: 'span 2', paddingInline: 4, minHeight: 44, minWidth: 0, borderRadius: corner.control },
    '& > .MuiToggleButton-root:nth-child(n+4)': { gridColumn: 'span 3' },
  },
  '& > [data-tiles] > button.MuiToggleButton-root': { height: 72 },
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
  '& > button': { width: 48, height: 48, borderRadius: corner.control, fontWeight: 600 },
})
const Steps = styled('div')({
  flex: 1,
  minWidth: 0,
  position: 'relative',
  height: 44,
  '& > u': { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'none', '& > i': { flex: 1, height: 6, borderRadius: corner.tick, background: role('outline-variant') }, '& > i[data-on]': { height: 20, borderRadius: corner.indicator, background: role('accent') } },
  '& > .MuiInputBase-root': { display: 'flex', height: '100%', '&:focus-within': { outline: `2px solid ${role('primary')}`, borderRadius: corner.small } },
  '& input': { margin: 0, padding: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', touchAction: 'none' },
})
const Preview = styled('p')({ ...ellipsis, lineHeight: '52px', color: role('on-surface'), paddingInline: 4 })
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, padding: '0 4px', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500 })

const TAPS: readonly Tap[] = ['once', 'onward']
const SIZES = Array.from({ length: ZOOM.max - ZOOM.min + 1 }, (_, i) => ZOOM.min + i)
export function ReadingSettings({ lang, tall, fontSize, sample }: { lang: Language; tall: boolean; fontSize: number; sample: string }) {
  const { t } = useTranslation('reader')
  const { zoom, bookFace, ruby, wideTurning, tallTurning, tap, sentenceAction, playerBar, searchResult } = useSettings()
  const [preview, setPreview] = useState<number | null>(null)
  const dragging = useRef(false)
  const size = preview ?? zoom
  const px = Math.max(15, fontSize + (size - zoom) * 2)
  const direction = t(tall ? 'turnTall' : 'turnWide')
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
      <Head>
        {t('settings')}
        <IconButton testId={ids.reader.settingsClose} size="medium" icon="close" label={t('collapse')} onClick={reader.quiet} />
      </Head>
      <Group>
        <Line>
          <span>
            {t('size')} · {t('pixels', { px })}
          </span>
          <Button testId={ids.reader.sizeReset} disabled={size === 0} onClick={() => setSettings({ zoom: 0 })}>
            {t('resetSize')}
          </Button>
        </Line>
        <Preview data-testid={ids.reader.sizePreview} lang={lang.code} style={{ fontFamily: bookFace === 'serif' ? serif : fonts.gothic, fontSize: px }}>
          {sample}
        </Preview>
        <Size role="group" aria-label={t('size')} data-state={size}>
          <IconButton testId={ids.reader.smaller} glyph={letter(serif, 16)} label={t('smaller')} disabled={zoom <= ZOOM.min} onClick={() => step(-1)} />
          <Steps>
            <u aria-hidden="true">
              {SIZES.map((n) => (
                <i key={n} data-on={n === size || undefined} />
              ))}
            </u>
            <TextInput
              testId={ids.reader.size}
              type="range"
              label={t('size')}
              value={String(size)}
              onChange={(v) => (dragging.current ? setPreview(Number(v)) : setSettings({ zoom: Number(v) }))}
              input={{
                ...ZOOM,
                step: 1,
                'aria-valuetext': t('pixels', { px }),
                onPointerDown: (e) => {
                  dragging.current = true
                  e.currentTarget.setPointerCapture(e.pointerId)
                },
                onPointerUp: (e) => {
                  if (dragging.current) setSettings({ zoom: e.currentTarget.valueAsNumber })
                  dragging.current = false
                  setPreview(null)
                },
                onLostPointerCapture: () => {
                  dragging.current = false
                  setPreview(null)
                },
              }}
            />
          </Steps>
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
        <h2>{direction}</h2>
        <Tiles<Turning>
          testId={ids.reader.turning}
          label={direction}
          value={tall ? tallTurning : wideTurning}
          onChange={(v) => setSettings(tall ? { tallTurning: v } : { wideTurning: v })}
          options={[
            { value: 'pages', sample: <Icon name="book" size={30} />, label: t('pages') },
            { value: 'scroll', sample: <Icon name="scroll" size={30} />, label: t('scroll') },
          ]}
        />
      </Group>
      <Group>
        <h2>{t('sentenceAction.label')}</h2>
        <Segmented<typeof sentenceAction>
          className="sentence-actions"
          testId={ids.reader.sentenceAction}
          label={t('sentenceAction.label')}
          value={sentenceAction}
          options={(['actions', 'explain', 'listen', 'both', 'none'] as const).map((value) => ({ value, label: t(`sentenceAction.${value}`) }))}
          onChange={(value) => setSettings({ sentenceAction: value })}
        />
        <small>{t(`sentenceAction.${sentenceAction}Hint`)}</small>
      </Group>
      {(sentenceAction === 'actions' || sentenceAction === 'listen' || sentenceAction === 'both') && (
        <Group>
          <h2>{t('tap.range')}</h2>
          <Segmented<Tap> testId={ids.reader.tap} label={t('tap.range')} value={tap === 'onward' ? 'onward' : 'once'} options={TAPS.map((value) => ({ value, label: t(`tap.${value}`) }))} onChange={(value) => setSettings({ tap: value })} />
        </Group>
      )}
      <Group>
        <h2>{t('bar.label')}</h2>
        <Segmented<typeof playerBar> testId={ids.reader.barMode} label={t('bar.label')} value={playerBar} options={(['always', 'auto', 'hidden'] as const).map((value) => ({ value, label: t(`bar.${value}`) }))} onChange={(value) => setSettings({ playerBar: value })} />
        <small>{t(`bar.${playerBar}Hint`)}</small>
      </Group>
      <Group>
        <h2>{t('search.label')}</h2>
        <Segmented<typeof searchResult>
          testId={ids.reader.searchResult}
          label={t('search.label')}
          value={searchResult}
          options={[
            { value: 'explain', label: t('search.explain') },
            { value: 'locate', label: t('search.locate') },
          ]}
          onChange={(value) => setSettings({ searchResult: value })}
        />
        <small>{t('search.hint')}</small>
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
