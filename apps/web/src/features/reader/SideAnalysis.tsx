import { styled } from '@mui/material/styles'
import { Fragment, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { clampRatio } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { corner, motion, role, SAFE_BOTTOM, stateLayer } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'
import { useExplain } from '../explain/index.ts'
import { showPicked } from './dom.ts'
import { Grammar, Syntax } from './Folds.tsx'
import { NoteField, Translation } from './parts.tsx'
import { SideBar } from './SideBar.tsx'
import { SideVocabulary } from './SideVocabulary.tsx'
import { useNoteFocus } from './useNoteFocus.ts'

/** 横屏右边的一栏：像摊开的书的另一页，到边为止，和正文只隔一条线。竖屏的在 SplitAnalysis，两边各排各的 */
const Root = styled('section')({
  position: 'absolute',
  zIndex: 4,
  inset: '0 0 var(--keyboard,0px) auto',
  width: 'var(--panel)',
  display: 'flex',
  flexDirection: 'column',
  container: 'reader-panel / inline-size',
  // 宽屏上不让一行太长，意思离原形也不太远。上中下三段对齐
  '--inset': 'max(clamp(20px,5cqi,56px),(100cqi - 1080px) / 2)',
  paddingBottom: SAFE_BOTTOM,
  background: role('paper'),
  borderLeft: `1px solid ${role('outline-variant')}`,
  color: role('on-surface'),
  fontSize: 'var(--panel-font)',
  lineHeight: 1.65,
  animation: `slide-in .28s ${motion.page}`,
  '[data-leaving] > &': { animation: `slide-out .2s ${motion.page} forwards` },
})
const RULE = `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`
/** 高度和左边的书眉一样，两边的图标在一条线上 */
const Bar = styled(SideBar)({ flex: 'none', height: 80, margin: '0 var(--inset)', borderBottom: RULE, '@media (max-height:500px)': { height: 52 } })
const Body = styled('div')({
  flex: 1,
  minHeight: 0,
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
  padding: '0 var(--inset) 28px',
  '--help-margin': '0 0 6px',
})
/** 译文自己占一段，和上面的按钮、下面的词表各隔一条线，不会以为喇叭念的是它 */
const Lead = styled('div')({ borderBottom: RULE, padding: '24px 0 22px', '&:empty': { display: 'none' }, '@media (max-height:500px)': { padding: '12px 0' } })
const Line = styled('div')({ fontSize: '1.24em', lineHeight: 1.55, fontWeight: 500, textWrap: 'pretty', overflowWrap: 'anywhere' })
/** 标题一样宽，两条的提要从同一个地方写起 */
const Head = styled(Pressable)({
  ...stateLayer,
  width: '100%',
  minHeight: 54,
  display: 'grid',
  gridTemplateColumns: 'auto minmax(4.6em,auto) minmax(0,1fr) 22px',
  alignItems: 'baseline',
  columnGap: 10,
  padding: '14px 12px',
  borderRadius: corner.book,
  lineHeight: 1.55,
  '&::before': { content: '""', width: 4, height: '1.1em', transform: 'translateY(.2em)', borderRadius: corner.tick, background: role('primary') },
  '& > b': { fontSize: '1.04em', fontWeight: 600 },
  '& > svg': { gridColumn: 4, alignSelf: 'start', marginTop: '.1em', color: role('on-surface-variant'), transition: 'transform .16s' },
  '&[aria-expanded=true] > svg': { transform: 'rotate(180deg)' },
  '&.Mui-focusVisible': { outlineOffset: -2 },
  // 很窄时提要换到标题下面，不挤成一条细长的字
  '@container reader-panel (max-width: 460px)': { gridTemplateColumns: 'auto minmax(0,1fr) 22px', '& > svg': { gridColumn: 3, gridRow: 1 }, '& > :not(b,svg)': { gridColumn: '2/-1' } },
})
/** 安静的一行：想写的时候直接写，写多了自己变高 */
const Note = styled('div')({
  borderTop: RULE,
  padding: '10px 0',
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr)',
  columnGap: 10,
  '& > svg': { marginTop: 11, color: role('on-surface-variant') },
  '& .MuiInputBase-root': { background: 'transparent', minHeight: 44, padding: '9px 10px', borderRadius: corner.control, fontSize: '1em', lineHeight: 1.6 },
})

interface SideProps {
  ratio: number
  book: Book
  auto: boolean
  s: Sentence
  word: number | null
  phrase: number | null
  onListen(): void
  onListenOnce(): void
  onEdit(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
  onStep(delta: number): void
  onResize(ratio: number): void
  onResized(ratio: number): void
}
export function SideAnalysis({ book, auto, s: stored, word, phrase, onListen, onListenOnce, onEdit, extra, onStep, ratio, onResize, onResized }: SideProps) {
  const { t } = useTranslation(['reader', 'common'])
  const body = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const ex = useExplain(book, stored, auto ? 'read' : 'paused')
  const { s } = ex
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只看是不是换了一句
  useLayoutEffect(() => void body.current?.scrollTo({ top: 0 }), [stored.id])
  // 在原句里点了一个词，右边把它露出来。同一个位置换了句子、补上了词，也要重新找
  // biome-ignore lint/correctness/useExhaustiveDependencies: 见上
  useLayoutEffect(() => {
    const box = body.current
    if (!box || box.contains(document.activeElement)) return
    return showPicked(box)
  }, [word, stored.id, s.words])
  useNoteFocus(note)
  return (
    <Root data-reader-aside="" aria-label={t('analysis')} data-testid={ids.reader.analysis} data-id={s.id}>
      <Grip ratio={ratio} onResize={onResize} onResized={onResized} />
      <Bar book={book} s={s} onStep={onStep} onListenOnce={onListenOnce} onListen={onListen} />
      <Body ref={body} data-study="">
        <Fragment key={stored.id}>
          <Lead>
            <Translation ex={ex} lang={book.lang} Line={Line} onWrite={onEdit} extra={extra} />
          </Lead>
          <SideVocabulary book={book} ex={ex} word={word} phrase={phrase} />
          <Syntax book={book} ex={ex} side Head={Head} />
          <Grammar book={book} ex={ex} side Head={Head} />
          <Note>
            <Icon name="edit" size={20} />
            <NoteField book={book} s={s} inputRef={note} rows={1} />
          </Note>
        </Fragment>
      </Body>
    </Root>
  )
}

const GripRoot = styled('div')({
  position: 'absolute',
  zIndex: 3,
  top: 0,
  bottom: 0,
  left: -12,
  width: 24,
  display: 'grid',
  placeItems: 'center',
  touchAction: 'none',
  cursor: 'col-resize',
  '&::after': { content: '""', width: 4, height: 48, borderRadius: corner.indicator, background: role('outline-variant'), transition: 'height .2s, background .2s' },
  '&:hover::after, &[data-held]::after': { height: 72, background: role('on-surface-variant') },
})
const STEP = 0.03
/** 正文和解释之间的分界，可以拖 */
function Grip({ ratio: current, onResize, onResized }: Pick<SideProps, 'ratio' | 'onResize' | 'onResized'>) {
  const { t } = useTranslation(['reader', 'common'])
  const [held, setHeld] = useState(false)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const ratio = (x: number) => (innerWidth - x) / innerWidth
  const end = (e: PointerEvent) => {
    if (!held) return
    cancelAnimationFrame(frame.current)
    setHeld(false)
    onResized(ratio(e.clientX))
  }
  const key = (e: KeyboardEvent<HTMLElement>) => {
    // Home 收到最窄，End 拉到最宽，和上下分开的那条线一样
    const to = { ArrowLeft: current + STEP, ArrowUp: current + STEP, ArrowRight: current - STEP, ArrowDown: current - STEP, Home: 0, End: 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    e.stopPropagation()
    onResized(to)
  }
  return (
    <GripRoot
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t('resize')}
      aria-valuemin={Math.round(clampRatio(0, innerWidth) * 100)}
      aria-valuemax={Math.round(clampRatio(1, innerWidth) * 100)}
      aria-valuenow={Math.round(current * 100)}
      aria-valuetext={t('percent', { n: Math.round(current * 100) })}
      data-testid={ids.reader.grip}
      data-held={held ? '' : undefined}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        setHeld(true)
      }}
      onPointerMove={(e) => {
        if (!held) return
        const { clientX } = e
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => onResize(ratio(clientX)))
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onResized(0.5)}
      onKeyDown={key}
    />
  )
}
