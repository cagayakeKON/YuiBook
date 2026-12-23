import { styled } from '@mui/material/styles'
import { type Word, wordClass } from '@yuibook/shared'
import { Fragment, type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Sentence, useSettings, wordText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { hideScrollbar, motion, radius, role, wordColors } from '../../theme/index.ts'
import { BookText, Button, IconButton, Surface } from '../../ui/index.ts'
import { SaveButton } from '../saving/index.ts'
import { explained, GrammarCard, NoteField, readingOf, SaveSentence, Translation, useWord, WordLink, WordTags } from './parts.tsx'
import { reader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

const Root = styled(Surface)({
  position: 'absolute',
  zIndex: 4,
  top: 12,
  bottom: 12,
  right: 12,
  width: 'calc(var(--panel) - 24px)',
  borderRadius: radius.outer,
  padding: '68px 20px 0',
  background: role('surface-container'),
  fontSize: 'var(--panel-font)',
  lineHeight: 1.65,
  animation: `slide-in .28s ${motion.page}`,
  '[data-leaving] > &': { animation: `slide-out .2s ${motion.page} forwards` },
  // 点的是右边那一页：解析在左边
  '&[data-mirrored]': { right: 'auto', left: 12, '--from': '-60px' },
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
  '& h2': { fontSize: '.95em', lineHeight: 1.5, fontWeight: 500, color: role('on-surface-variant'), margin: '20px 0 8px 6px' },
  '@media (max-height:500px)': { paddingBottom: 40, mask: 'linear-gradient(#000 calc(100% - 28px),transparent)' },
})
/** 译文一直留在上面，单词往下滚时还看得到 */
const Big = styled('p')({ position: 'sticky', top: 0, zIndex: 1, margin: '0 -12px', padding: '6px 18px 20px', fontSize: '1.35em', lineHeight: 1.6, fontWeight: 500, textWrap: 'pretty', background: role('surface-container'), '@media (max-height:500px)': { padding: '2px 18px 8px', fontSize: '1.15em', lineHeight: 1.45 } })
const Words = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 2,
  borderRadius: radius.inner,
  overflow: 'hidden',
  [theme.containerQueries('analysis').up(470)]: { gridTemplateColumns: '1fr 1fr', '& > :last-child:nth-of-type(odd)': { gridColumn: '1/-1' } },
}))
const Card = styled('div')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) 44px',
  alignItems: 'start',
  padding: '12px 4px 12px 18px',
  borderRadius: radius.joint,
  background: role('paper'),
  transition: 'background-color .2s',
  ...wordColors(),
  '&[data-on]': { background: `var(--word-container, ${role('primary-container')})` },
  '& > button': { marginTop: -4 },
  '& > div': { display: 'grid', gridTemplateColumns: 'minmax(0,5fr) minmax(0,7fr)', gridTemplateRows: 'auto 1fr', columnGap: 14 },
  '& .word': { color: `var(--word, ${role('on-surface')})`, fontSize: '1.4em', lineHeight: 1.35, justifySelf: 'start', '& > b': { fontWeight: 600 } },
  '& small': { fontSize: '.9em', lineHeight: 1.5, color: role('on-surface-variant') },
  '& p': { gridColumn: 2, gridRow: '1/3', lineHeight: 1.55, paddingTop: '.15em', '& > small': { display: 'block' } },
  [theme.containerQueries('analysis').up(470)]: { '& > div': { display: 'block' }, '& .word': { marginRight: 8 }, '& p': { padding: 0 } },
  // 词多，或者画面矮：词性接在意思后面，一屏放得下更多
  '[data-many] > &': { padding: '4px 2px 4px 14px', '& > button': { marginTop: 0 }, '& > div': { alignSelf: 'center' }, '& .word': { fontSize: '1.2em' }, [theme.containerQueries('analysis').up(470)]: { '& p > small': { display: 'inline', marginLeft: 8 } } },
}))
const Particles = styled('p')({
  margin: '14px 6px 0',
  fontSize: '.95em',
  lineHeight: 2,
  color: role('on-surface-variant'),
  '& b': { fontSize: '1.15em', lineHeight: 1, fontWeight: 500, color: role('on-surface') },
  '& > span': { whiteSpace: 'nowrap', marginRight: 16, display: 'inline-block' },
  '& > span[data-on]': { borderRadius: 6, background: role('primary-container'), boxShadow: `0 0 0 4px ${role('primary-container')}` },
})
const Structure = styled('p')({ background: role('paper'), borderRadius: radius.inner, padding: '16px 20px', lineHeight: 1.8 })
const GrammarList = styled('div')({
  display: 'grid',
  gap: 2,
  borderRadius: radius.inner,
  overflow: 'hidden',
  '& > *': { background: role('paper'), borderRadius: radius.joint, padding: '14px 8px 16px 20px' },
})
const Note = styled('div')({ '& .MuiInputBase-root': { background: role('paper'), borderRadius: radius.inner, minHeight: 72, padding: '14px 20px', fontSize: '1em', lineHeight: 1.8 } })

function WordCard({ book, s, word, text, on }: { book: Book; s: Sentence; word: Word; text: string; on: boolean }) {
  const { t } = useTranslation(['reader', 'common'])
  const { draft, meaning } = useWord(book, s, word)
  const reading = readingOf(word, text)
  return (
    <Card data-testid={ids.reader.wordItem} data-id={text} data-class={wordClass(word)} data-on={on || undefined}>
      <div>
        <WordLink className="word" book={book} s={s} word={word} text={text} />
        {reading && (
          <BookText as="small" lang={book.lang}>
            {reading}
          </BookText>
        )}
        <p>
          {meaning}
          <WordTags book={book} word={word} text={text} />
        </p>
      </div>
      {word.meaning && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
    </Card>
  )
}

/** 超过这么多个词，就排得紧一点 */
const MANY = 6
interface AnalysisProps {
  book: Book
  s: Sentence
  word: number | null
  /** 放在左边 */
  mirrored: boolean
  onListen(): void
  onListenOnce(): void
  onEdit(): void
  onResize(ratio: number): void
  onResized(ratio: number): void
}
/** 横屏：右侧直接给出译文、每个单词、结构和语法 */
export function Analysis({ book, s, word, mirrored, onListen, onListenOnce, onEdit, onResize, onResized }: AnalysisProps) {
  const { t } = useTranslation(['reader', 'common'])
  const body = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const { main, particles } = explained(s)
  // 大的按钮是点一句时没有做的那一种
  const once = useSettings((x) => x.tap) !== 'once'
  const picked = word === null ? null : s.words[word]
  const on = picked ? wordText(s, picked) : null
  // 点到的词滚到看得见的地方
  useLayoutEffect(() => {
    const box = body.current
    const hit = box?.querySelector<HTMLElement>('[data-on][data-class]')
    if (!box || !hit || on === null) return
    const r = hit.getBoundingClientRect()
    const q = box.getBoundingClientRect()
    const top = q.top + (box.firstElementChild as HTMLElement).offsetHeight + 4
    if (r.bottom > q.bottom - 60) box.scrollTop += r.bottom - q.bottom + 60
    else if (r.top < top) box.scrollTop -= top - r.top
  }, [on])
  useNoteFocus(note)
  return (
    <Root role="region" aria-label={t('analysis')} data-testid={ids.reader.analysis} data-id={s.id} data-mirrored={mirrored ? '' : undefined}>
      <Grip mirrored={mirrored} onResize={onResize} onResized={onResized} />
      <Top>
        <Button testId={once ? ids.reader.listenOnce : ids.reader.listen} variant="accent" icon={once ? 'speak' : 'play'} onClick={once ? onListenOnce : onListen} sx={{ height: 44, p: '0 18px 0 16px', fontSize: 15 }}>
          {t(once ? 'listenOnce' : 'listenFromHere')}
        </Button>
        {once ? <IconButton testId={ids.reader.listen} size="medium" icon="play" label={t('listenFromHere')} onClick={onListen} /> : <IconButton testId={ids.reader.listenOnce} size="medium" icon="speak" label={t('listenOnce')} onClick={onListenOnce} />}
        <SaveSentence book={book} s={s} />
        <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
        <u />
        <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('closeAnalysis')} onClick={reader.close} />
      </Top>
      <Body ref={body} key={s.id}>
        <Translation s={s} onAdd={onEdit}>
          {(text) => <Big data-testid={ids.reader.translation}>{text}</Big>}
        </Translation>
        <Words data-many={main.length > MANY || innerHeight < 500 ? '' : undefined}>
          {main.map((w) => (
            <WordCard key={w.text} book={book} s={s} {...w} on={w.text === on} />
          ))}
        </Words>
        {particles.length > 0 && (
          <Particles>
            {particles.map((w) => (
              <Fragment key={w.text}>
                <span data-testid={ids.reader.particle} data-id={w.text} data-on={w.text === on || undefined}>
                  <BookText as="b" lang={book.lang}>
                    {w.text}
                  </BookText>{' '}
                  {w.word.meaning}
                </span>
              </Fragment>
            ))}
          </Particles>
        )}
        {s.structure && (
          <>
            <h2>{t('structure')}</h2>
            <Structure data-testid={ids.reader.structure}>{s.structure}</Structure>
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
  left: -20,
  width: 28,
  display: 'grid',
  placeItems: 'center',
  touchAction: 'none',
  cursor: 'col-resize',
  '&[data-mirrored]': { left: 'auto', right: -20 },
  '&::after': { content: '""', width: 4, height: 48, borderRadius: 3, background: role('outline-variant'), transition: 'height .2s, background .2s' },
  '&:hover::after, &[data-held]::after': { height: 72, background: role('on-surface-variant') },
})
const STEP = 0.03
/** 正文和解析之间的分界，可以拖 */
function Grip({ mirrored, onResize, onResized }: Pick<AnalysisProps, 'mirrored' | 'onResize' | 'onResized'>) {
  const { t } = useTranslation(['reader', 'common'])
  const [held, setHeld] = useState(false)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const ratio = (x: number) => (mirrored ? x : innerWidth - x) / innerWidth
  const end = (e: PointerEvent) => {
    if (!held) return
    cancelAnimationFrame(frame.current)
    setHeld(false)
    onResized(ratio(e.clientX))
  }
  const key = (e: KeyboardEvent<HTMLElement>) => {
    const wider = mirrored ? -STEP : STEP
    const d = { ArrowLeft: wider, ArrowUp: STEP, ArrowRight: -wider, ArrowDown: -STEP }[e.key]
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    onResized(ratio(e.currentTarget.parentElement?.getBoundingClientRect()[mirrored ? 'right' : 'left'] ?? 0) + 12 / innerWidth + d)
  }
  return (
    <GripRoot
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t('resize')}
      aria-valuenow={50}
      data-testid={ids.reader.grip}
      data-mirrored={mirrored ? '' : undefined}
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
