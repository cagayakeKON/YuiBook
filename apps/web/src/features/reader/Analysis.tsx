import { styled } from '@mui/material/styles'
import { wordClass } from '@yuibook/shared'
import { Fragment, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, phraseOf, type Sentence, useSettings } from '../../data/index.ts'
import { clampRatio } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { corner, hideScrollbar, motion, radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { BookText, Button, IconButton, SkeletonLines, Surface } from '../../ui/index.ts'
import { type Explaining, useExplain } from '../explain/index.ts'
import { SaveButton } from '../saving/index.ts'
import { type Listed, listed } from './listed.ts'
import { canSave, GrammarCard, LookUpWord, NoteField, ParticleName, Phrase, SaveSentence, Translation, useWord, WordInSentence } from './parts.tsx'
import { reader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

const Root = styled(Surface)({
  position: 'absolute',
  zIndex: 4,
  top: 12,
  bottom: 'calc(12px + var(--keyboard,0px))',
  right: 12,
  width: 'calc(var(--panel) - 24px)',
  borderRadius: radius.outer,
  padding: '68px 20px 0',
  background: role('surface-container'),
  fontSize: 'var(--panel-font)',
  lineHeight: 1.65,
  animation: `slide-in .28s ${motion.page}`,
  '[data-leaving] > &': { animation: `slide-out .2s ${motion.page} forwards` },
  '@media (max-height:500px)': { top: 6, bottom: 6, padding: '54px 16px 0' },
})
const Top = styled('div')({
  position: 'absolute',
  top: 12,
  left: 20,
  right: 12,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  '& > u': { flex: 1 },
  '& > .MuiButton-root': { minWidth: 44, flex: '0 1 auto', whiteSpace: 'normal', lineHeight: '18px', padding: '0 10px' },
  '@container reader-panel (max-width: 356px)': { left: 12, right: 8, '& > .MuiButton-root': { padding: 0, width: 44, '& > .MuiButton-startIcon': { margin: 0 }, '& > .label': { display: 'none' } } },
  '@media (max-height:500px)': { top: 5, left: 14, right: 8 },
})
const Body = styled('div')({
  height: '100%',
  container: 'analysis / inline-size',
  overflow: 'hidden auto',
  ...hideScrollbar,
  margin: '0 -12px',
  padding: '0 12px 70px',
  mask: 'linear-gradient(#000 calc(100% - 56px),transparent)',
  // 译文下面本来就空着一段，按钮靠近它要解决的那句话，离单词远一点
  '--help-margin': '-6px 0 22px 6px',
  '& h2': { fontSize: '.95em', lineHeight: 1.5, fontWeight: 500, color: role('on-surface-variant'), margin: '20px 0 8px 6px' },
  '@media (max-height:500px)': { paddingBottom: 40, mask: 'linear-gradient(#000 calc(100% - 28px),transparent)' },
})
/** 译文一直留在上面，单词往下滚时还看得到 */
const Big = styled('p')({
  position: 'sticky',
  top: 0,
  zIndex: 1,
  margin: '0 -12px',
  padding: '6px 18px 16px',
  fontSize: '1.3em',
  lineHeight: 1.55,
  fontWeight: 500,
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  background: role('surface-container'),
  '&[data-long]': { position: 'static' },
  '@media (max-height:500px)': { padding: '2px 18px 8px', fontSize: '1.15em', lineHeight: 1.45 },
})
const Words = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 2,
  borderRadius: radius.inner,
  overflow: 'hidden',
  gridTemplateColumns: 'minmax(0,1fr)',
  [theme.containerQueries('analysis').up(470)]: {
    gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
    gridAutoFlow: 'dense',
    '--reading-room': '18px',
    // 词组和长释义本来就独占一行。只数半宽词卡，让落单的最后一张铺满。
    '& > :last-child:nth-child(odd of [data-at]:not([data-wide]))': { gridColumn: '1/-1' },
  },
}))
const Card = styled('div')({
  padding: '8px 14px 12px 16px',
  borderRadius: radius.joint,
  background: role('paper'),
  transition: 'background-color .2s',
  ...wordColors(),
  overflowWrap: 'anywhere',
  '&[data-wide]': { gridColumn: '1/-1' },
  // 点中的卡片自己有底色，剪下来的那个词换成纸的颜色，才看得出来
  '&[data-on]': { background: `var(--word-container, ${role('primary-container')})`, boxShadow: `inset 4px 0 ${role('primary')}`, '--mark-bg': role('paper') },
  // 收藏的图标和卡片的右边对齐
  '& > div > div:first-of-type > button': { margin: '-2px -12px 0 0' },
  // 词多，或者画面矮：排得紧一点，一屏放得下更多
  '[data-many] > &': { padding: '5px 12px 8px 14px', '--word-size': '1.25em' },
})
/** 词组占满一行，放在它的几个词前面 */
const PhraseCard = styled(Phrase)({ gridColumn: '1/-1', padding: '12px 4px 12px 18px', borderRadius: radius.joint, background: role('secondary-container'), color: role('on-secondary-container') })
const Particles = styled('div')({
  margin: '14px 6px 0',
  fontSize: '.95em',
  lineHeight: 2,
  color: role('on-surface-variant'),
  '& b': { fontSize: '1.15em', lineHeight: 1, fontWeight: 500, color: role('on-surface') },
  '& > span': { maxWidth: '100%', overflowWrap: 'anywhere', marginRight: 16, display: 'inline-block', '& > button': { marginLeft: 2 } },
  '& > span[data-on]': { borderRadius: corner.book, background: role('primary-container'), boxShadow: `0 0 0 4px ${role('primary-container')}` },
})
const Structure = styled('div')({ background: role('paper'), borderRadius: radius.inner, padding: '16px 20px', lineHeight: 1.8 })
const GrammarList = styled('div')({
  display: 'grid',
  gap: 2,
  borderRadius: radius.inner,
  overflow: 'hidden',
  '& > *': { background: role('paper'), borderRadius: radius.joint, padding: '14px 8px 16px 20px' },
})
const Note = styled('div')({ '& .MuiInputBase-root': { background: role('paper'), borderRadius: radius.inner, minHeight: 72, padding: '14px 20px', fontSize: '1em', lineHeight: 1.8 } })

function WordCard({ book, ex, word, text, on, spots }: { book: Book; ex: Explaining } & Listed) {
  const { t } = useTranslation(['reader', 'common'])
  const { draft, meaning } = useWord(book, ex.s, word)
  return (
    <Card data-testid={ids.reader.wordItem} data-id={text} data-at={word.at[0]} data-wide={meaning.length > 26 || text.length > 14 || word.lemma.length > 14 || !!word.note || undefined} data-class={wordClass(word)} data-on={on || undefined}>
      <WordInSentence book={book} ex={ex} word={word} meaning={meaning} spots={spots} action={canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />} />
    </Card>
  )
}

/** 超过这么多个词，就排得紧一点 */
const MANY = 6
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
  onResize(ratio: number): void
  onResized(ratio: number): void
}
/** 横屏：右侧直接给出译文、每个单词、结构和语法 */
export function Analysis({ book, auto, s: stored, word, onListen, onListenOnce, onEdit, extra, ratio, onResize, onResized }: AnalysisProps) {
  const { t } = useTranslation(['reader', 'common'])
  const body = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const ex = useExplain(book, stored, auto ? 'read' : 'paused')
  const { s } = ex
  const { main, particles } = listed(s, word)
  // 大的按钮是点一句时没有做的那一种。点了不朗读时，朗读才是这里最要紧的
  const once = useSettings((x) => x.sentenceAction !== 'both' || x.tap === 'onward')
  const quiet = useSettings((x) => x.sentenceAction === 'explain')
  const picked = word === null ? null : s.words[word]
  const on = picked?.at[0] ?? null
  // biome-ignore lint/correctness/useExhaustiveDependencies: 同一词位换句或流式补词后还要重新找到节点
  useLayoutEffect(() => {
    const box = body.current
    if (!box) return
    const line = box.querySelector(':scope > p')
    const hit = box.querySelector<HTMLElement>(`[data-at="${on}"]`)
    const move = () => {
      const q = box.getBoundingClientRect()
      const height = line?.getBoundingClientRect().height ?? 0
      const long = height > q.height * 0.4
      line?.toggleAttribute('data-long', long)
      if (!hit || on === null || box.contains(document.activeElement)) return
      const r = hit.getBoundingClientRect()
      const top = q.top + (long ? 0 : height) + 4
      if (r.top < top || r.bottom > q.bottom - 56) box.scrollTop += r.top - top
    }
    move()
    const observer = new ResizeObserver(move)
    observer.observe(box)
    if (line) observer.observe(line)
    if (hit) observer.observe(hit)
    return () => observer.disconnect()
  }, [on, s.id, s.words])
  useNoteFocus(note)
  return (
    <Root data-reader-aside="" role="region" aria-label={t('analysis')} data-testid={ids.reader.analysis} data-id={s.id} sx={{ container: 'reader-panel / inline-size' }}>
      <Grip ratio={ratio} onResize={onResize} onResized={onResized} />
      <Top>
        <Button testId={once ? ids.reader.listenOnce : ids.reader.listen} aria-label={t(once ? 'listenOnce' : 'listenFromHere')} variant={quiet ? 'accent' : 'tonal'} icon={once ? 'speak' : 'play'} onClick={once ? onListenOnce : onListen} sx={{ height: 44, fontSize: typeSize.bodySmall }}>
          <span className="label">{t(once ? 'listenOnce' : 'listenFromHere')}</span>
        </Button>
        {once ? <IconButton testId={ids.reader.listen} size="medium" icon="play" label={t('listenFromHere')} onClick={onListen} /> : <IconButton testId={ids.reader.listenOnce} size="medium" icon="speak" label={t('listenOnce')} onClick={onListenOnce} />}
        <SaveSentence book={book} s={s} />
        <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
        <u />
        <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('closeAnalysis')} onClick={reader.close} />
      </Top>
      <Body ref={body} key={s.id}>
        <Translation ex={ex} lang={book.lang} Line={Big} onWrite={onEdit} extra={extra} />
        <Words data-many={main.length > MANY || innerHeight < 500 ? '' : undefined}>
          {main.map((w, i) => {
            const phrase = phraseOf(s, w.word)
            const before = main[i - 1]
            const first = phrase && (!before || phraseOf(s, before.word) !== phrase)
            return (
              <Fragment key={w.word.at[0]}>
                {first && <PhraseCard book={book} s={s} phrase={phrase} />}
                <WordCard book={book} ex={ex} {...w} />
              </Fragment>
            )
          })}
        </Words>
        {particles.length > 0 && (
          <Particles>
            {particles.map((w) => (
              <Fragment key={w.word.at[0]}>
                <span data-testid={ids.reader.particle} data-id={w.text} data-at={w.word.at[0]} data-on={w.on || undefined}>
                  <BookText as="b" lang={book.lang}>
                    {w.text}
                  </BookText>{' '}
                  {w.word.meaning || <ParticleName book={book} word={w.word} />}
                  <LookUpWord book={book} s={s} word={w.word} />
                </span>
              </Fragment>
            ))}
          </Particles>
        )}
        {(s.structure || ex.asking) && (
          <>
            <h2>{t('structure')}</h2>
            <Structure data-testid={ids.reader.structure}>{s.structure || <SkeletonLines widths={[88, 54]} />}</Structure>
          </>
        )}
        {s.grammar.length > 0 && (
          <>
            <h2>{t('grammar')}</h2>
            <GrammarList>
              {s.grammar.map((g) => (
                <GrammarCard key={g.id} book={book} s={s} point={g} />
              ))}
            </GrammarList>
          </>
        )}
        <h2>{t('note')}</h2>
        <Note>
          <NoteField book={book} s={s} inputRef={note} />
        </Note>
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
