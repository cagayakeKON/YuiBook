import { styled } from '@mui/material/styles'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { clampRatio } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { corner, motion, role, SAFE_BOTTOM } from '../../theme/index.ts'
import { useExplain } from '../explain/index.ts'
import { OriginalBar, Steps, Study } from './Study.tsx'
import { useNoteFocus } from './useNoteFocus.ts'

/** 横屏：像摊开的书的另一页，到边为止，和正文只隔一条线 */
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
/** 高度和左边的书眉一样，两边的图标在一条线上 */
const Original = styled(OriginalBar)({ flex: 'none', height: 80, padding: '8px calc(var(--inset) - 10px) 0', '@media (max-height:500px)': { height: 56, paddingTop: 0 } })
const Body = styled('div')({
  flex: 1,
  minHeight: 0,
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
  padding: '10px var(--inset) 24px',
  '--help-margin': '0 0 18px',
  '@media (max-height:500px)': { paddingTop: 2 },
})
const Foot = styled(Steps)({ marginInline: 'var(--inset)', '& > button': { marginInline: -10 }, '@media (max-height:500px)': { '& > button': { minHeight: 44 } } })

interface AnalysisProps {
  ratio: number
  book: Book
  auto: boolean
  s: Sentence
  word: number | null
  onListen(): void
  onListenOnce(): void
  onEdit(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
  onStep(delta: number): void
  onResize(ratio: number): void
  onResized(ratio: number): void
}
export function Analysis({ book, auto, s: stored, word, onListen, onListenOnce, onEdit, extra, onStep, ratio, onResize, onResized }: AnalysisProps) {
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
    box.querySelector('[data-vocabulary] > [data-on]')?.scrollIntoView({ block: 'nearest' })
  }, [word, stored.id, s.words])
  useNoteFocus(note)
  return (
    <Root data-reader-aside="" aria-label={t('analysis')} data-testid={ids.reader.analysis} data-id={s.id}>
      <Grip ratio={ratio} onResize={onResize} onResized={onResized} />
      <Original book={book} s={s} closeLabel={t('closeAnalysis')} onListenOnce={onListenOnce} onListen={onListen} />
      <Body ref={body} data-study="">
        <Study key={stored.id} book={book} ex={ex} word={word} side note={note} onEdit={onEdit} extra={extra} />
      </Body>
      <Foot book={book} s={s} onStep={onStep} />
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
function Grip({ ratio: current, onResize, onResized }: Pick<AnalysisProps, 'ratio' | 'onResize' | 'onResized'>) {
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
    const d = { ArrowLeft: STEP, ArrowUp: STEP, ArrowRight: -STEP, ArrowDown: -STEP }[e.key]
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    onResized(current + d)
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
