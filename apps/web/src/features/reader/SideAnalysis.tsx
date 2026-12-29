import { styled } from '@mui/material/styles'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, setSettings, useSettings } from '../../data/index.ts'
import { clampRatio } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { corner, fadeBelow, hideScrollbar, motion, proseFont, role, SAFE_BOTTOM } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { reveal } from './dom.ts'
import { GrammarPoints } from './GrammarPoints.tsx'
import { RULE, size, unit } from './look.ts'
import { NoteText, useNoting, WriteNote } from './Noting.tsx'
import { Particles } from './Particles.tsx'
import { SideBar } from './SideBar.tsx'
import { ColumnChoice, SideVocabulary } from './SideVocabulary.tsx'
import { Structure } from './Structure.tsx'
import { type Opened, useReader } from './store.ts'
import { Translation } from './Translation.tsx'
import { useEntries } from './words.tsx'

/** 横屏右边的一栏：像摊开的书的另一页，到边为止，和正文只隔一条线。竖屏的在 SplitAnalysis，两边各排各的 */
const Root = styled('section')({
  ...unit,
  position: 'absolute',
  zIndex: 4,
  inset: '0 0 var(--keyboard,0px) auto',
  width: 'var(--panel)',
  display: 'flex',
  flexDirection: 'column',
  container: 'reader-panel / inline-size',
  // 拖得很宽时不让一行太长，内容放在中间
  '--inset': 'max(20px,(100cqi - 760px) / 2)',
  paddingBottom: SAFE_BOTTOM,
  background: role('paper'),
  borderLeft: `1px solid ${role('outline-variant')}`,
  color: role('on-surface'),
  fontSize: size(14),
  lineHeight: 1.6,
  '&::after': { content: '""', position: 'absolute', inset: 'auto 0 0', height: `calc(20px + ${SAFE_BOTTOM})`, pointerEvents: 'none', background: `linear-gradient(transparent, ${role('paper')} calc(100% - ${SAFE_BOTTOM}))` },
  animation: `slide-in .28s ${motion.page}`,
  '[data-leaving] > &': { animation: `slide-out .2s ${motion.leave} forwards` },
})
/** 图标和左边书眉的图标在一条线上 */
const Bar = styled(SideBar)({ flex: 'none', height: 72, paddingTop: 8, '@media (max-height:500px)': { height: 52, paddingTop: 0 } })
/** 译文是这一栏的正题：留在上面，不跟着下面滚走。左边一条细细的书的颜色，下面一条短一点的线 */
const Folio = styled('div')({
  position: 'relative',
  flex: 'none',
  padding: '8px var(--inset) 18px',
  '--help-margin': '10px 0 0',
  zIndex: 1,
  '&::after': { content: '""', position: 'absolute', inset: 'auto var(--inset) 0', height: 1, background: RULE },
  // 下面滚上来的字慢慢变淡，不在这条线上切断
  '&::before': fadeBelow(role('paper')),
  '&:empty': { padding: 0, '&::after, &::before': { display: 'none' } },
  '@media (max-height:500px)': { paddingBlock: '2px 10px' },
})
const Quote = styled('div')({
  position: 'relative',
  paddingLeft: 16,
  '&::before': { content: '""', position: 'absolute', inset: '5px auto 5px 0', width: 3, borderRadius: corner.tick, background: `color-mix(in srgb, ${role('primary')} 84%, ${role('outline-variant')})` },
})
/** 很长的译文在自己这一块里滚，下面的词语还留得出地方 */
const Text = styled('div')({
  maxHeight: `min(${size(154)},34vh)`,
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  fontSize: size(19),
  lineHeight: 1.72,
  fontWeight: 500,
  letterSpacing: '.022em',
  lineBreak: 'strict',
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  // 三行以上的是一段话，不再用标题的字号
  '&[data-prose]': { fontSize: size(17), lineHeight: 1.75 },
  '@container reader-panel (max-width: 400px)': { '&:not([data-prose])': { fontSize: size(18) } },
})
const Flow = styled('div')({ flex: 1, minHeight: 0, overflow: 'hidden auto', overscrollBehavior: 'contain', ...hideScrollbar, paddingBottom: 18 })
const Section = styled('section')({ margin: '0 var(--inset)', '& + &': { borderTop: `1px solid ${RULE}` }, '& > .inside': { paddingBottom: 18 }, '& > .inside:empty': { paddingBottom: 0 } })
const Top = styled('div')({ display: 'flex', alignItems: 'center', gap: 5, minHeight: 50, '& > h2': { flex: 'none', margin: 0, font: 'inherit' }, '& > :nth-of-type(1):not(h2)': { marginLeft: 'auto' } })
const Fold = styled(Pressable)({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  minHeight: 34,
  marginLeft: -7,
  padding: '0 6px 0 7px',
  borderRadius: corner.small,
  whiteSpace: 'nowrap',
  '& > b': { fontSize: size(15), fontWeight: 620, letterSpacing: '.02em' },
  '& > small': { fontSize: size(12), lineHeight: 1.25, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& > svg': { color: role('on-surface-variant'), transition: 'transform .18s' },
  '&[aria-expanded=false] > svg': { transform: 'rotate(-90deg)' },
  '&::after': { content: '""', position: 'absolute', inset: '-5px 0' },
})

interface ChapterProps {
  testId: string
  title: string
  count?: number
  open: boolean
  onToggle(): void
  /** 标题右边的 */
  side?: ReactNode
  children: ReactNode
}
/** 一段：标题能收起来，几段可以一起开着 */
function Chapter({ testId, title, count, open, onToggle, side, children }: ChapterProps) {
  const root = useRef<HTMLElement>(null)
  const inside = useId()
  const pressed = useRef(false)
  // 是自己点开的才滚过去，一进来就展开着的不动
  useLayoutEffect(() => {
    if (open && pressed.current && root.current) reveal(root.current)
    pressed.current = false
  }, [open])
  return (
    <Section ref={root}>
      <Top>
        <h2>
          <Fold
            data-testid={testId}
            aria-expanded={open}
            aria-controls={open ? inside : undefined}
            onClick={() => {
              pressed.current = true
              onToggle()
            }}
          >
            <b>{title}</b>
            {!!count && <small>{count}</small>}
            <Icon name="chevronDown" size={16} />
          </Fold>
        </h2>
        {side}
      </Top>
      {open && (
        <div id={inside} className="inside">
          {children}
        </div>
      )}
    </Section>
  )
}

interface ChosenProps {
  word: number | null
  phrase: number | null
  span?: Opened['span'] | undefined
}
/** 译文下面接着往下读的一整篇：词语、助词、句子结构、语法、笔记 */
function Study({ all, book, ex, word, phrase, span }: { /** 不是就先只画词语 */ all: boolean; book: Book; ex: Explaining } & ChosenProps) {
  const { t } = useTranslation('reader')
  const { s, asking } = ex
  const [words, setWords] = useState(true)
  const [note, setNote] = useState(true)
  const structure = useSettings((x) => x.sideStructure)
  const grammar = useSettings((x) => x.sideGrammar)
  const { entries, particles } = useEntries({ book, ex, word })
  const noting = useNoting(book, s)
  return (
    <>
      {entries.length + particles.length > 0 && (
        <Chapter testId={ids.reader.toggleWords} title={t('study.words')} count={entries.length} open={words} onToggle={() => setWords(!words)} side={words && entries.length > 0 && <ColumnChoice />}>
          <div data-vocabulary="">
            <SideVocabulary book={book} ex={ex} phrase={phrase} entries={entries} />
            <Particles book={book} ex={ex} particles={particles} side />
          </div>
        </Chapter>
      )}
      {all && (s.structure || s.syntax?.length || asking) && (
        <Chapter testId={ids.reader.toggleStructure} title={t('structure')} open={structure} onToggle={() => setSettings({ sideStructure: !structure })}>
          <Structure book={book} ex={ex} span={span} side />
        </Chapter>
      )}
      {all && s.grammar.length > 0 && (
        <Chapter testId={ids.reader.toggleGrammar} title={t('grammar')} count={s.grammar.length} open={grammar} onToggle={() => setSettings({ sideGrammar: !grammar })}>
          <GrammarPoints book={book} ex={ex} span={span} side />
        </Chapter>
      )}
      {all && (
        <Chapter testId={ids.reader.toggleNote} title={t('study.note')} open={note || noting.editing} onToggle={() => setNote(!note)} side={<WriteNote noting={noting} />}>
          <NoteText book={book} s={s} noting={noting} />
        </Chapter>
      )}
    </>
  )
}

/** 画到了第几步：每画到屏幕上一帧加一，到 last 为止。start 就是 last 时一次画全 */
function useSteps(start: number, last: number): number {
  const [step, setStep] = useState(start)
  useEffect(() => {
    if (step >= last) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setStep(step + 1), 0)
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [step, last])
  return step
}
/** 刚点开时先画译文，让人马上看见；过三帧、译文已经看得清了再画词语，然后是别的。这一栏正从右边进来，看不出先后（2026-12-26） */
const WORDS = 3
const ALL = 4

interface SideProps extends ChosenProps {
  /** 刚点开的，不是转屏幕换过来的 */
  entering: boolean
  ratio: number
  book: Book
  ex: Explaining
  /** 第几次点开。同一句再点一次也从头看起 */
  turn: number
  onListenOnce(): void
  onEdit(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
  onStep(delta: number): void
  /** 拖动期间仅做视觉宽度预览，松手后由 onResized 一次性精排并保存 */
  onResize(ratio: number): void
  /** null 是还原成没有拖过的样子 */
  onResized(ratio: number | null): void
}
export function SideAnalysis({ entering, book, ex, turn, word, phrase, span, onListenOnce, onEdit, extra, onStep, ratio, onResize, onResized }: SideProps) {
  const { t } = useTranslation(['reader', 'common'])
  const { s } = ex
  // 从菜单里来写笔记的，输入框要在点的那一下就在，不然 iPad 不打开键盘
  const noting = useReader((x) => x.noting > 0)
  const steps = useSteps(entering && !noting ? 0 : ALL, ALL)
  const step = noting ? ALL : steps
  // 换一句、又点开一次，译文和下面都是新的一块，自然停在最上面。不用再滚，也就不会先闪一下别的地方
  const fresh = `${ex.s.id}/${turn}`
  return (
    <Root data-reader-aside="" aria-label={t('analysis')} data-testid={ids.reader.analysis} data-id={s.id}>
      <Grip ratio={ratio} onResize={onResize} onResized={onResized} />
      <Bar book={book} s={s} onStep={onStep} onListenOnce={onListenOnce} />
      <Folio key={`lead ${fresh}`}>
        <Translation bookId={book.id} ex={ex} lang={book.lang} Quote={Quote} Text={Text} font={proseFont(book.record.explainLang)} onWrite={onEdit} extra={extra} />
      </Folio>
      <Flow key={fresh} data-study="">
        {step >= WORDS && <Study all={step >= ALL} book={book} ex={ex} word={word} phrase={phrase} span={span} />}
      </Flow>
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
  '&::after': { content: '""', width: 4, height: 46, borderRadius: corner.indicator, background: role('outline-variant'), transition: 'background .14s' },
  '&:hover::after, &:focus-visible::after, &[data-held]::after': { background: role('primary') },
  // 从上到下的一长条不画框，只在拖的那一小段外面画
  '&:focus-visible': { outline: 'none', '&::after': { outline: `2px solid ${role('primary')}`, outlineOffset: 3 } },
})
const STEP = 0.03
/** 正文和解释之间的分界，可以拖 */
function Grip({ ratio: current, onResize, onResized }: Pick<SideProps, 'ratio' | 'onResize' | 'onResized'>) {
  const { t } = useTranslation(['reader', 'common'])
  const [held, setHeld] = useState(false)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const ratio = (x: number) => clampRatio((innerWidth - x) / innerWidth, innerWidth)
  const [live, setLive] = useState<number | null>(null)
  const end = (e: PointerEvent) => {
    if (!held) return
    cancelAnimationFrame(frame.current)
    setHeld(false)
    setLive(null)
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
      aria-valuenow={Math.round((live ?? current) * 100)}
      aria-valuetext={t('percent', { n: Math.round((live ?? current) * 100) })}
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
        frame.current = requestAnimationFrame(() => {
          const next = ratio(clientX)
          setLive(next)
          onResize(next)
        })
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onResized(null)}
      onKeyDown={key}
    />
  )
}
