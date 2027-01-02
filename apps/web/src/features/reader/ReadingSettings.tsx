import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, chooseReaderImmersive, type Paper, type Sentence, setSettings, type Turning, useReaderImmersive, useSettings, ZOOM } from '../../data/index.ts'
import { isAndroidNative } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, ellipsis, fonts, grip, hideScrollbar, motion, paperInk, paperStyle, phonePaper, role, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, sheetMotion, typeSize, wellColor } from '../../theme/index.ts'
import { Button, Floating, Icon, IconButton, RadioGroup, RadioOption, Segmented, Switch, TextInput, Tiles, useSheetDrag } from '../../ui/index.ts'
import { phoneHeading } from '../settings/index.ts'
import { SoundOptions, TapRange } from '../sound/index.ts'
import { Sample } from './Flow.tsx'
import { openLookUp } from './Header.tsx'
import { reader } from './store.ts'

const phone = '@media (max-width:599.95px)'
const rule = `1px solid color-mix(in srgb, ${role('outline-variant')} 58%, transparent)`
const Root = styled(Floating)({
  inset: '0 0 var(--keyboard,0px) auto',
  width: 'max(344px,var(--panel))',
  borderRadius: 0,
  borderLeft: rule,
  zIndex: 9,
  // 占住右栏的一整块，和解释一样从右边进出
  animation: `slide-in .28s ${motion.page}`,
  '[data-leaving] > &': { animation: `slide-out .18s ${motion.leave} forwards` },
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  '& [data-look=theme]': { backgroundColor: 'var(--app-paper) !important', color: 'var(--app-ink) !important' },
  '&[data-tall]': {
    ...phonePaper(230),
    ...sheetMotion,
    '--inset': 'clamp(16px, 5vw, 26px)',
    inset: 'auto 0 var(--keyboard,0px)',
    marginInline: 'auto',
    width: 'min(100%,720px)',
    height: `min(calc(680px + ${SAFE_BOTTOM}), 78dvh)`,
    maxHeight: `calc(100dvh - 60px - ${SAFE_TOP} - var(--keyboard,0px))`,
    paddingInline: `${SAFE_LEFT} ${SAFE_RIGHT}`,
    borderRadius: `${corner.outer}px ${corner.outer}px 0 0`,
    border: 0,
    '& header': { touchAction: 'none', userSelect: 'none' },
    '& header::before': grip,
  },
})
/** 不跟着滚的一块：标题、分类，还有正在调的样子 */
const Fixed = styled('div')({
  flex: 'none',
  padding: '4px 14px 10px',
  [phone]: { padding: '6px var(--inset) 0' },
  '& > .MuiToggleButtonGroup-root': {
    display: 'flex',
    padding: 0,
    background: 'none',
    borderRadius: 0,
    borderBottom: rule,
    gap: 0,
    '& > button.MuiToggleButton-root': {
      position: 'relative',
      minHeight: 48,
      height: 'auto',
      minWidth: 0,
      flex: '1 1 auto',
      lineHeight: '18px',
      whiteSpace: 'normal',
      padding: '6px 2px',
      fontSize: typeSize.caption,
      fontWeight: 500,
      '&.Mui-selected': { color: role('primary'), background: 'none', boxShadow: 'none', fontWeight: 650, '&::before': { inset: 'auto calc(50% - 16px) 0', height: 3, borderRadius: corner.tick, background: 'currentColor', boxShadow: 'none' } },
    },
  },
})
const Head = styled('header')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  minHeight: 68,
  paddingTop: 6,
  [phone]: {
    minHeight: 60,
    marginRight: -9,
    '&& > h2': { paddingLeft: 0, fontSize: typeSize.title, fontWeight: 650, lineHeight: '30px' },
    '&& small': { lineHeight: '19px' },
  },
  '& > h2': { paddingLeft: 4, fontWeight: 600, fontSize: typeSize.bodyLarge, lineHeight: '22px' },
  '& small': { display: 'block', fontSize: typeSize.captionSmall, lineHeight: '16px', fontWeight: 400, color: role('on-surface-variant') },
})
const Body = styled('div')({
  minHeight: 0,
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  overscrollBehavior: 'contain',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: 18,
  alignContent: 'start',
  flex: 1,
  padding: '10px 18px 24px',
  [phone]: { ...hideScrollbar, gap: 14, padding: `12px var(--inset) calc(20px + ${SAFE_BOTTOM})` },
})
/** 一组设置：看得见的名字，下面是选项 */
const Group = styled('section')({
  '& > h3': { display: 'flex', alignItems: 'center', gap: 8, padding: '0 4px 6px', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') },
  minWidth: 0,
  '& > small': { display: 'block', padding: '6px 4px 0', fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant') },
  '& > .MuiToggleButtonGroup-root:not([data-tiles])': { display: 'flex', overflow: 'visible', '& > .MuiToggleButton-root': { flex: '1 1 auto', whiteSpace: 'normal', lineHeight: '18px', height: 'auto', minHeight: 40, padding: '2px 5px' } },
  [phone]: {
    '& > h3': { ...phoneHeading, padding: '0 0 8px' },
    '& > small': { paddingInline: 0, lineHeight: '20px' },
    '& > .MuiToggleButtonGroup-root:not([data-tiles])': {
      borderRadius: corner.pill,
      background: wellColor,
      '& > button.MuiToggleButton-root': { flex: '1 1 0', minHeight: 40, paddingInline: 4, '&.Mui-selected': { fontWeight: 600 } },
    },
    '& > [data-tiles]': { gap: 10, gridTemplateColumns: 'repeat(2,minmax(0,1fr))' },
    '& > [data-tiles] > button.MuiToggleButton-root': {
      height: 'auto',
      minHeight: 50,
      padding: '6px 8px',
      borderRadius: corner.control,
      whiteSpace: 'normal',
      lineHeight: '20px',
      backgroundColor: wellColor,
      '&.Mui-selected': { boxShadow: `inset 0 0 0 2px ${role('primary')}`, fontWeight: 600 },
      '&.Mui-selected:not([data-look])': { backgroundColor: role('primary-container'), color: role('on-primary-container') },
    },
  },
  // 样子和名字并排，几组设置一屏看得完
  '& > [data-tiles] > button.MuiToggleButton-root': { height: 50, flexDirection: 'row', gap: 10, borderRadius: corner.panel, '& > b': { fontSize: typeSize.title, lineHeight: '30px' }, '& > svg': { width: 24, height: 24 } },
})
/** 轻点以后做什么：整行都能点，只有前面的圆圈表示选的是哪个。说明只写选中的那一个 */
const Choices = styled('div')({
  '& label': { minHeight: 44, padding: '10px 4px', '&:has(:checked)': { background: 'none', color: 'inherit' }, '& b': { fontSize: typeSize.body }, '& small': { paddingBottom: 2, fontSize: typeSize.caption } },
  [phone]: {
    '& label': { padding: '10px 0', '&:has(:checked) b': { fontWeight: 600, color: role('primary') }, '& small': { marginTop: 3, color: role('on-surface-variant') } },
  },
  '& label + label': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`, borderRadius: 0 },
})
const Size = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  height: 56,
  padding: '0 6px',
  borderRadius: corner.panel,
  background: role('surface-container'),
  '--icon-fg': role('on-surface'),
  [phone]: { background: wellColor, borderRadius: corner.control, height: 52, paddingInline: 2 },
  '& > button': { width: 48, height: 48, borderRadius: corner.control, fontWeight: 600 },
})
const Steps = styled('div')({
  flex: 1,
  minWidth: 0,
  position: 'relative',
  height: 44,
  '& > u': { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'none', '& > i': { flex: 1, height: 6, borderRadius: corner.tick, background: role('outline-variant') }, '& > i[data-on]': { height: 20, borderRadius: corner.indicator, background: role('accent') } },
  [phone]: { '& > u > i[data-on]': { background: role('primary'), height: 16, borderRadius: corner.joint } },
  '& > .MuiInputBase-root': { display: 'flex', height: '100%', '&:focus-within': { outline: `2px solid ${role('primary')}`, borderRadius: corner.small } },
  '& input': { margin: 0, padding: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', touchAction: 'none' },
})
/** 照现在的设置画一行正文。调字号、字体、注音时一直看得见 */
const Preview = styled('p')({
  ...ellipsis,
  marginTop: 10,
  padding: '0 14px',
  height: 76,
  lineHeight: '84px',
  borderRadius: corner.panel,
  background: role('surface'),
  color: role('on-surface'),
  [phone]: { marginBottom: 4, paddingInline: 12, lineHeight: '85px', borderRadius: corner.control, textAlign: 'center' },
})
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, padding: '0 4px', [phone]: { padding: 0, fontSize: typeSize.body }, fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500 })

const ACTIONS = ['actions', 'word', 'explain', 'listen', 'both', 'none'] as const
const SIZES = Array.from({ length: ZOOM.max - ZOOM.min + 1 }, (_, i) => ZOOM.min + i)
type Tab = 'look' | 'color' | 'tap' | 'audio'
interface Layers {
  analysis: boolean
  dialogs: boolean
}
interface LayerProps {
  layers: Layers
  onLayers(layers: Layers): void
}
const Quick = styled('div')({ display: 'flex', gap: 8, paddingBlock: '4px 6px', '& button': { flex: 1, height: 44, whiteSpace: 'normal', lineHeight: 1.15, paddingInline: 6 } })
const Diagram = styled('span')({
  position: 'relative',
  flex: 'none',
  width: 22,
  height: 30,
  border: '1.5px solid',
  borderRadius: corner.joint,
  '&::before': { content: '""', position: 'absolute', inset: 3, background: 'repeating-linear-gradient(currentColor 0 1px, transparent 1px 4px)', opacity: 0.45 },
  '&::after': { content: '""', position: 'absolute', inset: '50% 0 0', background: 'currentColor', borderRadius: '0 0 2px 2px' },
  '&[data-mode=card]::after': { inset: '0 0 0 34%', borderRadius: '2px' },
  '&[data-mode=peek]::after': { inset: '70% 0 0' },
  '&[data-mode=inline]::after': { inset: '35% 2px 39%', borderRadius: corner.tick },
})

interface PaperProps {
  paper: Paper
  onPaper(mode: Paper): void
}
interface ReadingSettingsProps extends PaperProps, LayerProps {
  compact: boolean
  chapter: Chapter
  fromSound: boolean
  book: Book
  tall: boolean
  isPhone: boolean
  fontSize: number
  /** 正在读的那一句，用来看样子 */
  sample: Sentence | undefined
}
export function ReadingSettings({ compact, chapter, fromSound, layers, onLayers, paper, onPaper, book, tall, isPhone, fontSize, sample }: ReadingSettingsProps) {
  const { t } = useTranslation('reader')
  const [tab, setTab] = useState<Tab>(fromSound ? 'audio' : 'look')
  const close = () => (fromSound ? reader.show('sound') : reader.quiet())
  const drag = useSheetDrag(close)
  const { zoom, bookFace, ruby } = useSettings()
  const [preview, setPreview] = useState<number | null>(null)
  const size = preview ?? zoom
  const px = Math.max(15, fontSize + (size - zoom) * 2)
  const { lang } = book
  return (
    <Root role="dialog" data-tall={tall || undefined} aria-label={t('settings')} data-testid={ids.reader.settingsPanel}>
      <Fixed>
        <Head {...(tall ? drag : {})}>
          <h2>
            {t('settings')}
            <small>{t(tab === 'audio' ? 'soundScope' : 'settingsScope')}</small>
          </h2>
          <IconButton testId={ids.reader.settingsClose} size="medium" icon="close" label={t('collapse')} onClick={close} />
        </Head>
        {compact && (
          <Quick>
            <Button variant="tonal" icon="search" testId={ids.reader.find} onClick={() => reader.show('find')}>
              {t('find')}
            </Button>
            <Button variant="tonal" icon="ask" testId={ids.reader.lookUp} onClick={openLookUp}>
              {t('lookUp')}
            </Button>
          </Quick>
        )}
        <Segmented<Tab>
          testId={ids.reader.settingsTab}
          label={t('settings')}
          value={tab}
          options={[
            { value: 'look', label: t('tabLook') },
            { value: 'color', label: t('tabColor') },
            { value: 'tap', label: t('tabTap') },
            { value: 'audio', label: t('tabSound') },
          ]}
          onChange={setTab}
        />
        {(tab === 'look' || tab === 'color') && (
          <Preview data-testid={ids.reader.sizePreview} lang={lang.code} style={{ ...paperStyle(paper), ...paperInk[paper], fontFamily: bookFace === 'serif' ? bookFont(lang) : fonts.gothic, fontSize: px }}>
            {sample ? <Sample book={book} s={sample} ruby={ruby} /> : book.title}
          </Preview>
        )}
      </Fixed>
      <Body key={tab}>
        {tab === 'look' && <Look lang={lang} tall={tall} size={size} px={px} onPreview={setPreview} />}
        {tab === 'color' && <Colors paper={paper} onPaper={onPaper} lang={lang} layers={layers} onLayers={onLayers} />}
        {tab === 'tap' && <Tapping isPhone={isPhone} tall={tall} />}
        {tab === 'audio' && <SoundOptions book={book} chapter={chapter} onLeave={reader.quiet} onCorrect={() => reader.correct(true)} />}
      </Body>
    </Root>
  )
}

/** 字号、字体、注音、翻页、分词 */
function Look({ lang, tall, size, px, onPreview }: { lang: Language; tall: boolean; size: number; px: number; onPreview(zoom: number | null): void }) {
  const { t } = useTranslation('reader')
  const { zoom, bookFace, ruby, recut, wideTurning, tallTurning } = useSettings()
  const immersive = useReaderImmersive()
  const dragging = useRef(false)
  const direction = t(tall ? 'turnTall' : 'turnWide')
  const serif = bookFont(lang)
  const step = (d: number) => setSettings({ zoom: Math.max(ZOOM.min, Math.min(ZOOM.max, zoom + d)) })
  const letter = (font: string, size?: number): ReactNode => (
    <b aria-hidden="true" lang={lang.code} style={{ fontFamily: font, ...(size ? { fontSize: size, fontWeight: 600 } : {}) }}>
      {lang.sample}
    </b>
  )
  return (
    <>
      {lang.readingAbove && (
        <Line>
          {t('ruby')}
          <Switch testId={ids.reader.ruby} label={t('ruby')} checked={ruby} onChange={(on) => setSettings({ ruby: on })} />
        </Line>
      )}
      <Group>
        <Line>
          <span>
            {t('size')} · {t('pixels', { px })}
          </span>
          <Button testId={ids.reader.sizeReset} edge="end" disabled={size === 0} onClick={() => setSettings({ zoom: 0 })}>
            {t('resetSize')}
          </Button>
        </Line>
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
              onChange={(v) => (dragging.current ? onPreview(Number(v)) : setSettings({ zoom: Number(v) }))}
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
                  onPreview(null)
                },
                onLostPointerCapture: () => {
                  dragging.current = false
                  onPreview(null)
                },
              }}
            />
          </Steps>
          <IconButton testId={ids.reader.larger} glyph={letter(serif, 25)} label={t('larger')} disabled={zoom >= ZOOM.max} onClick={() => step(1)} />
        </Size>
      </Group>
      <Group>
        <h3>{t('face')}</h3>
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
        <h3>{direction}</h3>
        <Tiles<Turning>
          testId={ids.reader.turning}
          label={direction}
          value={tall ? tallTurning : wideTurning}
          onChange={(v) => setSettings(tall ? { tallTurning: v } : { wideTurning: v })}
          options={[
            { value: 'pages', sample: <Icon name="book" size={24} />, label: t('pages') },
            { value: 'scroll', sample: <Icon name="scroll" size={24} />, label: t('scroll') },
          ]}
        />
      </Group>
      <Group>
        <Line>
          {t('recut.label')}
          <Switch testId={ids.reader.recut} label={t('recut.label')} checked={recut} onChange={(on) => setSettings({ recut: on })} />
        </Line>
        <small>{t('recut.hint')}</small>
      </Group>
      {isAndroidNative() && (
        <Line>
          {t('hideSystemBars')}
          <Switch testId={ids.reader.hideSystemBars} label={t('hideSystemBars')} checked={immersive} onChange={chooseReaderImmersive} />
        </Line>
      )}
    </>
  )
}
function Colors({ paper, onPaper, layers, onLayers, lang }: PaperProps & LayerProps & { lang: Language }) {
  const { t } = useTranslation('reader')
  const letter = (
    <b aria-hidden="true" lang={lang.code} style={{ fontFamily: bookFont(lang) }}>
      {lang.sample}
    </b>
  )
  return (
    <>
      <Group>
        <h3>{t('paper')}</h3>
        <Tiles<Paper>
          testId={ids.reader.paper}
          label={t('paper')}
          value={paper}
          onChange={onPaper}
          options={[
            { value: 'light', look: 'light', sample: letter, label: t('day') },
            { value: 'dark', look: 'dark', sample: letter, label: t('night') },
            { value: 'theme', look: 'theme', sample: letter, label: t('followTheme') },
            { value: 'white', look: 'white', sample: letter, label: t('white') },
          ]}
        />
      </Group>
      <section>
        <Line>
          {t('analysisPaper')}
          <Switch testId={ids.reader.analysisPaper} label={t('analysisPaper')} checked={layers.analysis} onChange={(analysis) => onLayers({ ...layers, analysis })} />
        </Line>
        <Line>
          {t('dialogPaper')}
          <Switch testId={ids.reader.dialogPaper} label={t('dialogPaper')} checked={layers.dialogs} onChange={(dialogs) => onLayers({ ...layers, dialogs })} />
        </Line>
      </section>
    </>
  )
}

/** 点一句以后做什么、读多少，播放条，点搜索结果 */
function Tapping({ isPhone, tall }: { isPhone: boolean; tall: boolean }) {
  const { t } = useTranslation('reader')
  const { sentenceAction, playerBar, searchResult, analysisMode } = useSettings()
  const speaks = sentenceAction === 'actions' || sentenceAction === 'listen' || sentenceAction === 'both'
  return (
    <>
      {tall && (
        <Group>
          <h3>{t('opening.title')}</h3>
          <Tiles<typeof analysisMode>
            testId={ids.reader.analysisMode}
            label={t('opening.title')}
            value={analysisMode}
            onChange={(value) => setSettings({ analysisMode: value })}
            options={(['split', 'peek', 'card', 'inline'] as const).map((value) => ({ value, sample: <Diagram data-mode={value} aria-hidden="true" />, label: t(`opening.${value}`) }))}
          />
        </Group>
      )}
      <Group>
        <h3>{t('sentenceAction.label')}</h3>
        <Choices>
          <RadioGroup label={t('sentenceAction.label')} value={sentenceAction} onChange={(value) => setSettings({ sentenceAction: value })}>
            {ACTIONS.map((value) => (
              <RadioOption key={value} testId={ids.reader.sentenceAction} value={value} title={t(`sentenceAction.${value}`)} detail={value === sentenceAction && t(`sentenceAction.${value}Hint`)} />
            ))}
          </RadioGroup>
        </Choices>
      </Group>
      {(!isPhone || speaks) && (
        <Group>
          <h3>{t('tap.range')}</h3>
          <TapRange />
          <small>{t(speaks ? 'tap.rangeHint' : 'tap.rangeModes')}</small>
        </Group>
      )}
      <Group>
        <h3>{t('bar.label')}</h3>
        <Segmented<typeof playerBar> testId={ids.reader.barMode} label={t('bar.label')} value={playerBar} options={(['always', 'auto', 'hidden'] as const).map((value) => ({ value, label: t(`bar.${value}`) }))} onChange={(value) => setSettings({ playerBar: value })} />
        <small>{t(`bar.${playerBar}Hint`)}</small>
      </Group>
      <Group>
        <h3>{t('search.label')}</h3>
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
    </>
  )
}
