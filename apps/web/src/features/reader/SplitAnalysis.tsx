import { styled } from '@mui/material/styles'
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, setSettings, useSettings } from '../../data/index.ts'
import { chosenRatio, SPLIT_BAR, SPLIT_MIN, splitMax, splitRatio, splitTapped, UNSET } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, hideScrollbar, motion, rising, role, SAFE_BOTTOM, sinking } from '../../theme/index.ts'
import { Pressable, useIsLeaving } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { Sample } from './Flow.tsx'
import { GrammarPoints } from './GrammarPoints.tsx'
import { RULE, size, unit } from './look.ts'
import { NoteText, useNoting, WriteNote } from './Noting.tsx'
import { Particles } from './Particles.tsx'
import { SplitBar, SplitSteps } from './SplitBar.tsx'
import { SplitVocabulary } from './SplitVocabulary.tsx'
import { Structure } from './Structure.tsx'
import { type Opened, type Part, reader, useReader } from './store.ts'
import { Translation } from './Translation.tsx'
import { useEntries } from './words.tsx'

/** 竖屏完整详解。分栏给正文让位，侧滑卡片盖在正文上并在卡内展示原句。 */
const Root = styled('section')({
  ...unit,
  position: 'absolute',
  zIndex: 5,
  inset: 'auto 0 var(--keyboard,0px)',
  // 换一样看、内容还没有查到，高度都不变，正文不会上下跳
  height: `calc(${SPLIT_BAR}px + (100% - var(--keyboard,0px)) * var(--split))`,
  '--inset': 'clamp(16px,4.4vw,40px)',
  fontSize: size(14),
  lineHeight: 1.6,
  color: role('on-surface'),
  // 点一下线、松开手，高度慢慢停住。跟着手指拖、软键盘出来时不等
  '&[data-card]': {
    inset: 'calc(68px + env(safe-area-inset-top,0px)) 0 var(--keyboard,0px) auto',
    height: 'auto',
    width: 'min(91%,510px)',
    borderRadius: '22px 0 0 22px',
    overflow: 'hidden',
    boxShadow: '0 6px 36px #0003',
    background: role('paper'),
    transition: `translate .25s ${motion.page}`,
    translate: 'var(--drag,0px)',
    '@starting-style': { translate: '100%' },
    '&[data-dragging]': { transition: 'none' },
    '[data-leaving] &': { translate: '100%', transition: `translate .19s ${motion.leave}` },
    '& > div': { transition: 'none', translate: 'none', opacity: 1 },
  },
  '&[data-settling]': { transition: `height .24s ${motion.page}` },
  // 收起时盖在重新出来的播放条上面，自己滑下去
  '[data-leaving] > &': { zIndex: 6 },
})
/** 升起来、滑下去的是里面这一层。外面那一层一直在它该在的地方，正文按它量要让多少，不会量到半路上 */
const Sheet = styled('div')({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  ...rising,
  '[data-leaving] &': sinking,
  // 还在往上走的时候，底下露出来的一截是纸
  '&::after': { content: '""', position: 'absolute', inset: '100% 0 auto', height: 60, background: role('paper') },
})
const Passage = styled('div')({ fontSize: size(18), lineHeight: 2.1, padding: '4px var(--inset)', maxHeight: '19dvh', overflowY: 'auto', overscrollBehavior: 'contain', flex: 'none', overflowWrap: 'anywhere', borderBottom: `1px solid ${RULE}` })
const Original = styled('div')({
  '[data-card] &::after': { content: '""', position: 'absolute', top: 12, left: 6, width: 4, height: 22, borderRadius: corner.tick, background: role('outline-variant') },
  position: 'relative',
  flex: 'none',
  height: SPLIT_BAR,
  padding: '0 9px 0 14px',
  background: role('surface'),
  '&::before': { content: '""', position: 'absolute', inset: 'auto 0 100%', height: 18, pointerEvents: 'none', background: `linear-gradient(transparent,${role('surface')})` },
  '@media (min-width: 700px)': { paddingInline: 'calc(var(--inset) - 6px)' },
})
const Divider = styled('div')({
  position: 'relative',
  zIndex: 2,
  flex: 'none',
  height: 1,
  background: role('outline-variant'),
  cursor: 'row-resize',
  touchAction: 'none',
  // 线很细，上下都留出手指按得到的地方。按钮在它上面一层
  '&::before': { content: '""', position: 'absolute', inset: '-10px 0 -20px' },
  '&::after': { content: '""', position: 'absolute', left: '50%', top: -1.5, width: 44, height: 4, marginLeft: -22, borderRadius: corner.indicator, background: `color-mix(in srgb, ${role('primary')} 64%, ${role('outline-variant')})`, transition: 'background .16s' },
  '&:hover::after, &[data-held]::after': { background: role('primary') },
  '&:focus-visible': { outline: 'none', '&::after': { outline: `2px solid ${role('primary')}`, outlineOffset: 3 } },
})
const Pane = styled('div')({ minHeight: 0, flex: 1, display: 'flex', flexDirection: 'column', containerType: 'size', background: role('paper'), '&:not([data-typing])': { paddingBottom: SAFE_BOTTOM } })
/** 译文留在上面，下面换哪一样看都在。很长的在自己这一块里滚 */
const Lead = styled('div')({ flex: 'none', padding: '13px var(--inset) 4px', '--help-margin': '8px 0 4px', '&:empty': { padding: 0 } })
const Quote = styled('div')({ position: 'relative' })
const Text = styled('div')({
  maxHeight: `min(${size(118)},32cqh)`,
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  fontSize: size(17),
  lineHeight: 1.7,
  fontWeight: 550,
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
})
const Tabs = styled('div')({
  flex: 'none',
  display: 'flex',
  justifyContent: 'space-between',
  gap: 10,
  padding: '0 calc(var(--inset) + 2px)',
  borderBottom: `1px solid ${RULE}`,
  '@media (min-width: 700px)': { justifyContent: 'flex-start', gap: 36 },
})
const Tab = styled(Pressable)({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
  padding: '0 3px',
  borderRadius: corner.indicator,
  fontSize: size(14),
  fontWeight: 500,
  whiteSpace: 'nowrap',
  color: role('on-surface-variant'),
  // 放不下时四个一起让，写不完的用省略号，不叠在一起
  minWidth: 0,
  '& > span': { overflow: 'hidden', textOverflow: 'ellipsis' },
  '& > small': { fontSize: size(11), fontWeight: 400, fontVariantNumeric: 'tabular-nums', opacity: 0.9 },
  // 写过笔记的，后面一个小点
  '& > i': { width: 5, height: 5, marginLeft: 1, borderRadius: '50%', background: role('primary') },
  '&[aria-selected=true]': { color: role('primary'), fontWeight: 650, '&::before': { content: '""', position: 'absolute', inset: 'auto 1px -1px', height: 3, borderRadius: corner.indicator, background: role('primary') } },
  '&.Mui-focusVisible': { outlineOffset: -3 },
  // 相邻两个之间的空也按得到
  '&::after': { content: '""', position: 'absolute', inset: '0 -5px' },
})
const Views = styled('div')({
  position: 'relative',
  flex: 1,
  minHeight: 0,
  // 还能往下滚时，最后一行慢慢变淡，不被下面的“上一句、下一句”切成两半
  '&::after': { content: '""', position: 'absolute', inset: 'auto 0 0', height: 20, pointerEvents: 'none', background: `linear-gradient(transparent,${role('paper')})` },
})
/** 四样都在，只看得见一样，各自滚到哪里都留着 */
const View = styled('div')({
  position: 'absolute',
  inset: 0,
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  ...hideScrollbar,
  padding: '13px var(--inset) 24px',
  '&[data-words]': { padding: '1px calc(var(--inset) - 7px) 20px', '& > h2': { marginInline: 7 }, '& > h2 + ul': { marginInline: 0 } },
  '&[data-off]': { visibility: 'hidden' },
})
const NoteHead = styled('div')({ display: 'flex', alignItems: 'center', height: 32, marginBottom: 6, '& > h2': { margin: '0 auto 0 0', fontSize: size(15), lineHeight: 1.5, fontWeight: 600 } })

const STEP = 0.04
/** 高度停稳要多久，比上面的 transition 多留一点 */
const SETTLE = 280
/** 拖得比最矮的还低这么多，就是要收起来 */
const CLOSE = 0.1

interface ChosenProps {
  word: number | null
  phrase: number | null
  span?: Opened['span'] | undefined
}
interface SplitProps extends ChosenProps {
  book: Book
  ex: Explaining
  /** 第几次点开。同一句再点一次也从头看起 */
  turn: number
  height: number
  card: boolean
  /** 软键盘开着，地方都留给正在写的笔记 */
  typing: boolean
  onListenOnce(): void
  onEdit(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
  onStep(delta: number): void
}
export function SplitAnalysis({ book, card, ex, turn, word, phrase, span, height, typing, onListenOnce, onEdit, extra, onStep }: SplitProps) {
  const { t, i18n } = useTranslation('reader')
  const drag = useRef<number | null>(null)
  const ruby = useSettings((x) => x.ruby)
  const kept = useSettings((x) => x.splitRatio)
  // 退场保留手指松开时的高度。退场途中重新打开（包括同一句）时，改用已保存的比例。
  const [dragged, setDragged] = useState<{ turn: number; ratio: number } | null>(null)
  const [settling, setSettling] = useState(false)
  useEffect(() => {
    if (!settling) return
    const id = setTimeout(() => setSettling(false), SETTLE)
    return () => clearTimeout(id)
  }, [settling])
  const leaving = useIsLeaving()
  const shown = splitRatio(dragged?.turn === turn ? chosenRatio(dragged.ratio) : kept, height)
  const root = useRef<HTMLElement>(null)
  // 换一句、又点开一次，译文和下面都是新的一块，自然停在最上面。不用再滚，也就不会先闪一下别的地方
  const fresh = `${ex.s.id}/${turn}`
  const release = () => {
    drag.current = null
    root.current?.removeAttribute('data-dragging')
    root.current?.style.removeProperty('--drag')
  }
  return (
    <Root
      ref={root}
      data-mode={card ? 'card' : 'split'}
      data-card={card || undefined}
      data-analysis-sheet={leaving || card ? undefined : ''}
      data-settling={settling ? '' : undefined}
      data-testid={ids.reader.analysis}
      data-id={ex.s.id}
      aria-label={t('analysis')}
      lang={i18n.language}
      style={{ '--split': shown } as CSSProperties}
    >
      <Sheet>
        <Original
          {...(card
            ? {
                'data-testid': ids.reader.cardHandle,
                style: { touchAction: 'none', cursor: 'grab' },
                onPointerDown: (e: PointerEvent<HTMLElement>) => {
                  if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return
                  drag.current = e.clientX
                  root.current?.setAttribute('data-dragging', '')
                  e.currentTarget.setPointerCapture(e.pointerId)
                },
                onPointerMove: (e: PointerEvent<HTMLElement>) => {
                  if (drag.current !== null && root.current) root.current.style.setProperty('--drag', `${Math.max(0, e.clientX - drag.current)}px`)
                },
                onPointerUp: (e: PointerEvent<HTMLElement>) => {
                  if (drag.current !== null && e.clientX - drag.current > 64) reader.close()
                  release()
                },
                onPointerCancel: release,
              }
            : {})}
        >
          <SplitBar book={book} s={ex.s} onListenOnce={onListenOnce} />
        </Original>
        {card ? (
          !typing && (
            <Passage key={fresh} lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }}>
              <Sample book={book} s={ex.s} ruby={ruby} />
            </Passage>
          )
        ) : (
          <Handle
            ratio={shown}
            height={height}
            root={root}
            onMove={(next) => {
              setDragged(next === null ? null : { turn, ratio: next })
              setSettling(false)
            }}
            onSettle={(next) => {
              setDragged(null)
              setSettling(true)
              setSettings({ splitRatio: next === UNSET ? next : splitRatio(next, height) })
            }}
          />
        )}
        <Pane data-typing={typing || undefined}>
          <Lead key={`lead ${fresh}`}>
            <Translation bookId={book.id} ex={ex} lang={book.lang} Quote={Quote} Text={Text} onWrite={onEdit} extra={extra} />
          </Lead>
          <Study key={fresh} book={book} ex={ex} word={word} phrase={phrase} span={span} />
          {!typing && <SplitSteps book={book} s={ex.s} onStep={onStep} />}
        </Pane>
      </Sheet>
    </Root>
  )
}

const PARTS: readonly Part[] = ['words', 'structure', 'grammar', 'note']
/** 词语、句子结构、语法、笔记，一次看一样 */
function Study({ book, ex, word, phrase, span }: { book: Book; ex: Explaining } & ChosenProps) {
  const { t } = useTranslation('reader')
  const { s } = ex
  const part = useReader((x) => x.part)
  const { entries, particles } = useEntries({ book, ex, word })
  const noting = useNoting(book, s)
  const id = useId()
  const names = { words: t('study.words'), structure: t('study.structure'), grammar: t('grammar'), note: t('note') }
  const counts = { words: entries.length, structure: 0, grammar: s.grammar.length, note: 0 }
  const views = {
    words: (
      <>
        <SplitVocabulary book={book} ex={ex} phrase={phrase} entries={entries} />
        <Particles book={book} ex={ex} particles={particles} side={false} />
      </>
    ),
    structure: <Structure book={book} ex={ex} span={span} side={false} />,
    grammar: <GrammarPoints book={book} ex={ex} span={span} side={false} />,
    note: (
      <>
        <NoteHead>
          <h2>{t('study.myNote')}</h2>
          <WriteNote noting={noting} brief />
        </NoteHead>
        <NoteText book={book} s={s} noting={noting} />
      </>
    ),
  }
  const key = (e: KeyboardEvent<HTMLElement>) => {
    const now = PARTS.indexOf(part)
    const to = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: PARTS.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    e.stopPropagation()
    const next = PARTS.at(to % PARTS.length) ?? part
    reader.turn(next)
    e.currentTarget.querySelector<HTMLElement>(`[data-id=${next}]`)?.focus()
  }
  return (
    <>
      <Tabs role="tablist" aria-label={t('analysis')} onKeyDown={key}>
        {PARTS.map((p) => (
          <Tab key={p} role="tab" id={`${id}${p}`} data-testid={ids.reader.studyTab} data-id={p} aria-selected={p === part} aria-controls={`${id}${p}-view`} tabIndex={p === part ? 0 : -1} onClick={() => reader.turn(p)}>
            <span>{names[p]}</span>
            {counts[p] > 0 && <small>{counts[p]}</small>}
            {p === 'note' && !!noting.text && <i />}
          </Tab>
        ))}
      </Tabs>
      <Views>
        {PARTS.map((p) => (
          <View key={p} role="tabpanel" id={`${id}${p}-view`} aria-labelledby={`${id}${p}`} data-study={p === part ? '' : undefined} data-off={p === part ? undefined : ''} data-words={p === 'words' ? '' : undefined} data-vocabulary={p === 'words' ? '' : undefined} inert={p !== part}>
            {views[p]}
          </View>
        ))}
      </Views>
    </>
  )
}

interface HandleProps {
  ratio: number
  height: number
  root: RefObject<HTMLElement | null>
  /** null 是没有在拖 */
  onMove(ratio: number | null): void
  onSettle(ratio: number): void
}
/** 正文和解释之间的线。拖动改高度；不方便拖的点一下，见 splitTapped；键盘用方向键 */
function Handle({ ratio, height, root, onMove, onSettle }: HandleProps) {
  const { t } = useTranslation('reader')
  const [held, setHeld] = useState(false)
  const start = useRef<{ y: number; moved: boolean } | null>(null)
  const max = splitMax(height)
  /** 手指在这里时，下面占多高。按这一栏现在的底边算，开着键盘也对 */
  const at = (y: number) => {
    const bottom = root.current?.getBoundingClientRect().bottom ?? innerHeight
    return (bottom - y) / Math.max(1, bottom)
  }
  const end = (e: PointerEvent, cancelled = false) => {
    const from = start.current
    start.current = null
    setHeld(false)
    if (!from || cancelled) return onMove(null)
    if (!from.moved) return onSettle(splitTapped(ratio, height))
    const next = at(e.clientY)
    if (next < SPLIT_MIN - CLOSE) reader.close()
    else onSettle(chosenRatio(next))
  }
  const key = (e: KeyboardEvent<HTMLElement>) => {
    const next = { ArrowUp: ratio + STEP, ArrowRight: ratio + STEP, ArrowDown: ratio - STEP, ArrowLeft: ratio - STEP, Home: SPLIT_MIN, End: max, Enter: splitTapped(ratio, height) }[e.key]
    if (next === undefined) return
    e.preventDefault()
    e.stopPropagation()
    onSettle(next)
  }
  const percent = Math.round(ratio * 100)
  return (
    <Divider
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label={t('resizeSplit')}
      aria-valuemin={Math.round(SPLIT_MIN * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={percent}
      aria-valuetext={t('percent', { n: percent })}
      data-testid={ids.reader.sheetHandle}
      data-held={held ? '' : undefined}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { y: e.clientY, moved: false }
        setHeld(true)
      }}
      onPointerMove={(e) => {
        const from = start.current
        if (!from) return
        if (!from.moved && Math.abs(e.clientY - from.y) < 5) return
        from.moved = true
        onMove(at(e.clientY))
      }}
      onPointerUp={end}
      onPointerCancel={(e) => end(e, true)}
      onKeyDown={key}
    />
  )
}
