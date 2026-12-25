import { styled } from '@mui/material/styles'
import { type CSSProperties, Fragment, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Sentence, sentenceDraft, setSettings, useData, useSettings } from '../../data/index.ts'
import { clampSplit, SPLIT_BAR, SPLIT_MIN, splitMax } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { corner, role, SAFE_BOTTOM, stateLayer } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'
import { type Explaining, useExplain } from '../explain/index.ts'
import { showPicked } from './dom.ts'
import { Grammar, Syntax } from './Folds.tsx'
import { NoteField, placeOf, Translation } from './parts.tsx'
import { SplitBar, SplitSteps } from './SplitBar.tsx'
import { SplitVocabulary } from './SplitVocabulary.tsx'
import { reader, useReader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

/** 竖屏：上面是正文，下面是解释，中间一条线。没有浮起来的面板，也不重复写一遍原句 */
const Root = styled('section')({
  position: 'absolute',
  zIndex: 5,
  inset: 'auto 0 var(--keyboard,0px)',
  display: 'flex',
  flexDirection: 'column',
  // 解释短就只占那么高，剩下的还给正文
  maxHeight: `calc(${SPLIT_BAR}px + (100% - var(--keyboard,0px)) * var(--split))`,
  // 还在查的时候先占好，不一点一点往上顶
  '&[data-asking]': { height: `calc(${SPLIT_BAR}px + (100% - var(--keyboard,0px)) * var(--split))` },
  fontSize: 'var(--panel-font)',
  lineHeight: 1.6,
  color: role('on-surface'),
})
/** 属于正文这一边：底色和书页一样，正文滚到它上面时慢慢变淡 */
const Original = styled('div')({
  position: 'relative',
  flex: 'none',
  height: SPLIT_BAR,
  padding: '2px var(--inset) 0',
  background: role('surface'),
  '&::before': { content: '""', position: 'absolute', inset: 'auto 0 100%', height: 18, pointerEvents: 'none', background: `linear-gradient(transparent,${role('surface')})` },
  '& > div': { marginInline: -8 },
})
const Divider = styled('div')({
  position: 'relative',
  zIndex: 2,
  flex: 'none',
  height: 1,
  background: `color-mix(in srgb, ${role('primary')} 42%, ${role('outline-variant')})`,
  cursor: 'row-resize',
  touchAction: 'none',
  // 线很细，上下都留出手指按得到的地方。按钮在它上面一层
  '&::before': { content: '""', position: 'absolute', inset: '-10px 0 -20px' },
  '&::after': { content: '""', position: 'absolute', left: '50%', top: -2, width: 36, height: 5, marginLeft: -18, borderRadius: corner.indicator, background: role('primary'), transition: 'width .16s, margin .16s' },
  '&:hover::after, &[data-held]::after': { width: 52, marginLeft: -26 },
  '&:focus-visible': { outline: 'none', '&::after': { outline: `2px solid ${role('primary')}`, outlineOffset: 3 } },
})
const Pane = styled('div')({ minHeight: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', background: role('paper'), '&:not([data-typing])': { paddingBottom: SAFE_BOTTOM } })
const Scroll = styled('div')({
  minHeight: 0,
  flex: '1 1 auto',
  overflow: 'hidden auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
  padding: '20px var(--inset) 4px',
  '--help-margin': '0 0 16px',
})
const Foot = styled(SplitSteps)({ marginInline: 'var(--inset)', '& > button': { marginInline: -10 } })
/** 译文是这一栏的第一行，左边一条书的颜色 */
const Line = styled('div')({
  position: 'relative',
  margin: '0 0 14px',
  paddingLeft: 16,
  fontSize: '1.14em',
  lineHeight: 1.6,
  fontWeight: 500,
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  '&::before': { content: '""', position: 'absolute', inset: '.3em auto .3em 0', width: 4, borderRadius: corner.tick, background: role('primary') },
})
/** 左边一小段书的颜色，标题，收起时的提要，右边一个箭头。标题和提要一行放不下时，提要整个换到下一行 */
const Head = styled(Pressable)({
  ...stateLayer,
  width: '100%',
  minHeight: 54,
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '2px 16px',
  padding: '14px 38px 14px 24px',
  borderRadius: corner.book,
  lineHeight: 1.55,
  '&::before': { content: '""', position: 'absolute', left: 10, top: 'calc(14px + .22em)', width: 4, height: '1.1em', borderRadius: corner.tick, background: role('primary') },
  '& > b': { fontSize: '1.04em', fontWeight: 600 },
  '& > svg': { position: 'absolute', right: 10, top: 'calc(14px + .05em)', color: role('on-surface-variant'), transition: 'transform .16s' },
  '&[aria-expanded=true] > svg': { transform: 'rotate(180deg)' },
  '&.Mui-focusVisible': { outlineOffset: -2 },
})
const Note = styled('div')({
  borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`,
  padding: '14px 0 18px',
  '& .MuiInputBase-root': { background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)`, borderRadius: corner.control, minHeight: 64, padding: '12px 16px', fontSize: '1em', lineHeight: 1.7 },
})

const STEP = 0.04
/** 拖得比最矮的还低这么多，就是要收起来 */
const CLOSE = 0.1

interface SplitProps {
  book: Book
  auto: boolean
  s: Sentence
  word: number | null
  phrase: number | null
  height: number
  /** 软键盘开着，地方都留给正在写的笔记 */
  typing: boolean
  onListenOnce(): void
  onEdit(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
  onStep(delta: number): void
}
export function SplitAnalysis({ book, auto, s: stored, word, phrase, height, typing, onListenOnce, onEdit, extra, onStep }: SplitProps) {
  const { t, i18n } = useTranslation('reader')
  const kept = useSettings((x) => x.splitRatio)
  const [ratio, setRatio] = useState(kept)
  const shown = clampSplit(ratio, height)
  const ex = useExplain(book, stored, auto ? 'read' : 'paused')
  const root = useRef<HTMLElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  useNoteFocus(note)
  // 换了一句从头看起
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只看是不是换了一句
  useLayoutEffect(() => void scroll.current?.scrollTo({ top: 0 }), [stored.id])
  // 在原句里点了一个词，下面把它露出来。软键盘把这里挤矮时，正在写的笔记也要看得见
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了词、换了句子才滚
  useLayoutEffect(() => {
    const box = scroll.current
    if (!box) return
    const cancel = showPicked(box)
    const observer = new ResizeObserver(() => {
      if (document.activeElement === note.current) note.current?.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(box)
    return () => {
      cancel()
      observer.disconnect()
    }
  }, [word, stored.id])
  const settle = (next: number) => {
    const r = clampSplit(next, height)
    setRatio(r)
    setSettings({ splitRatio: r })
  }
  return (
    <Root ref={root} data-analysis-sheet="" data-asking={ex.asking || undefined} data-testid={ids.reader.analysis} data-id={stored.id} aria-label={t('analysis')} lang={i18n.language} style={{ '--split': shown, '--inset': 'clamp(18px,5vw,44px)' } as CSSProperties}>
      <Original>
        <SplitBar book={book} s={ex.s} onListenOnce={onListenOnce} />
      </Original>
      <Handle ratio={shown} height={height} root={root} onMove={setRatio} onSettle={settle} />
      <Pane data-typing={typing || undefined}>
        <Scroll ref={scroll} data-study="">
          <Fragment key={stored.id}>
            <Translation ex={ex} lang={book.lang} Line={Line} onWrite={onEdit} extra={extra} />
            <SplitVocabulary book={book} ex={ex} word={word} phrase={phrase} />
            <Syntax book={book} ex={ex} side={false} Head={Head} />
            <Grammar book={book} ex={ex} side={false} Head={Head} />
            <Noting book={book} ex={ex} input={note} />
          </Fragment>
        </Scroll>
        {!typing && <Foot book={book} s={ex.s} onStep={onStep} />}
      </Pane>
    </Root>
  )
}

/** 地方小，写过笔记、正要写的时候才有这一栏 */
function Noting({ book, ex: { s }, input }: { book: Book; ex: Explaining; input: Ref<HTMLTextAreaElement> }) {
  const has = useData((x) => x.records.notes.has(sentenceDraft(placeOf(book, s)).id))
  // 清空了笔记，正在写的那一栏也不能突然没有了
  const [had] = useState(has)
  const noting = useReader((x) => x.noting > 0)
  return noting || had || has ? (
    <Note>
      <NoteField book={book} s={s} inputRef={input} />
    </Note>
  ) : null
}

interface HandleProps {
  ratio: number
  height: number
  root: React.RefObject<HTMLElement | null>
  onMove(ratio: number): void
  onSettle(ratio: number): void
}
/** 正文和解释之间的线。拖动改高度；不方便拖的点一下，在一半和最高之间换；键盘用方向键 */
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
    if (!from || cancelled) return onMove(ratio)
    if (!from.moved) return onSettle(ratio > max - 0.02 ? 0.5 : max)
    const next = at(e.clientY)
    if (next < SPLIT_MIN - CLOSE) reader.close()
    else onSettle(next)
  }
  const key = (e: KeyboardEvent<HTMLElement>) => {
    const next = { ArrowUp: ratio + STEP, ArrowRight: ratio + STEP, ArrowDown: ratio - STEP, ArrowLeft: ratio - STEP, Home: SPLIT_MIN, End: max, Enter: ratio > max - 0.02 ? 0.5 : max }[e.key]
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
