import { type CSSObject, styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, brief, glosses, hasLetters, phraseOf, type Sentence, sentenceDraft, setSettings, spotsOf, useData, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, elevation, fonts, radius, role, SAFE_BOTTOM, typeSize, wordColors } from '../../theme/index.ts'
import { Bone, BookText, Button, Gloss, GlossRow, GlossText, IconButton } from '../../ui/index.ts'
import { type Explaining, useExplain } from '../explain/index.ts'
import { player, usePlayer } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { canSave, GrammarCard, LookUpWord, NoteField, Phrase, placeOf, readingOf, SaveSentence, Translation, useWord, WordInSentence } from './parts.tsx'
import { reader, useReader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

const Root = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  flex: 1,
  paddingInline: 'clamp(16px, 5vw, 44px)',
  overflowWrap: 'anywhere',
  borderRadius: corner.surface,
  background: role('paper'),
  textIndent: 0,
  textAlign: 'left',
  fontFamily: fonts.ui,
  fontWeight: 400,
  fontSize: 'var(--panel-font)',
  lineHeight: 1.6,
  animation: 'fade .2s ease-out',
  '@keyframes fade': { from: { opacity: 0.3 } },
})
const Words = styled(GlossRow)({
  display: 'block',
  margin: '0 -4px',
  textWrap: 'balance',
  '@media (max-width:340px)': { marginInline: -8 },
  // 短释义和两行释义并排时也对齐词头，覆盖按钮默认的居中基线。
  '&& > *': { verticalAlign: 'top', marginBottom: 2 },
  '&:not(:has(small:not(:empty))) small': { display: 'none' },
})
const cell: CSSObject = {
  // 写在词格上，避免被稍后注入的 Gloss（块级 flex）覆盖。单词放不下时整格换行。
  display: 'inline-flex',
  width: 'max-content',
  padding: '3px 8px 4px',
  minHeight: 44,
  minWidth: 26,
  maxWidth: '100%',
  flex: '0 0 auto',
  '--gloss-line': 1.28,
  '--gloss-reading': '13px',
  '--gloss-text': 'var(--font)',
  '--gloss-meaning': 'max(14px,calc(var(--panel-font) * .86))',
  '& > b': { maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere' },
  '& > i': { maxWidth: 'min(8em,100%)', textWrap: 'balance', overflowWrap: 'anywhere' },
  '&[data-on]': { boxShadow: `inset 0 -3px ${role('primary')}`, '& > i': { maxWidth: 'min(13em,100%)', color: role('on-surface'), fontWeight: 500 } },
  '&:not([data-on]) > b': { color: `color-mix(in srgb, var(--word, ${role('on-surface')}) 55%, ${role('on-surface')})` },
  '&:not([data-function]) > i': { color: role('on-surface') },
  // 矮屏收紧词格的留白，保留读音、词义和按钮触控高度。
  '@media (max-width:360px), (max-height:640px)': { padding: '1px 3px 3px', '--gloss-line': 1.2 },
  '@media (max-width:340px)': { paddingInline: 2, '--gloss-meaning': 'max(14px,calc(var(--panel-font) * .82))' },
  // 正在查时先留一点宽，意思填上以后不容易换行
  '&[data-roomy]': { minWidth: 'calc(var(--panel-font) * 3.4)' },
}
const Word = styled(Gloss)(cell)
const Still = styled(GlossText)(cell)
/** 词组：几个词下面画一条线，合起来写一个意思 */
const Together = styled('span')({
  display: 'inline-flex',
  width: 'max-content',
  flexDirection: 'column',
  alignItems: 'center',
  maxWidth: '100%',
  '& > span': { display: 'flex', flexWrap: 'wrap', maxWidth: '100%' },
  '& > i': { alignSelf: 'stretch', margin: '-5px 7px 7px', paddingTop: 1, borderTop: `2px solid ${role('outline-variant')}`, textAlign: 'center', fontSize: 'max(14px,calc(var(--panel-font) * .86))', lineHeight: 1.36 },
})
const Detail = styled('div')({
  marginTop: 10,
  padding: '10px 14px 14px 18px',
  borderRadius: radius.field,
  background: role('primary-container'),
  color: role('on-primary-container'),
  '--icon-fg': 'currentColor',
  '--pressed-fg': 'currentColor',
  ...wordColors(),
  // 这一块自己有底色，剪下来的词用纸的颜色垫着
  '--mark-bg': role('paper'),
  '--cut-fg': 'color-mix(in srgb, currentColor 82%, transparent)',
  '& > div:first-of-type > div:first-of-type > button': { margin: '-2px -10px 0 0' },
  '& > .phrase-row': { marginTop: 10, paddingTop: 10, borderTop: '1px solid color-mix(in srgb, currentColor 22%, transparent)' },
})
const Line = styled('div')({ fontSize: '1.08em', lineHeight: 1.55, fontWeight: 500, marginTop: 8, '@media (max-height:640px)': { marginTop: 4, lineHeight: 1.48 } })
const Row = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  margin: '4px -10px 0',
  // 一行放不下时，图标按钮一起换到下一行，还是靠右
  '& > span': { display: 'flex', marginLeft: 'auto' },
  '--text-fg': role('on-surface-variant'),
})
const Toggle = styled(Button)({
  height: 44,
  padding: '0 10px',
  fontSize: '1em',
  maxWidth: '100%',
  whiteSpace: 'normal',
  lineHeight: '20px',
  fontWeight: 400,
  '& > .MuiButton-startIcon': { margin: '0 -2px 0 -4px', '& > svg': { width: 16, height: 16, transition: 'transform .15s' } },
  '&[aria-expanded=true]': { backgroundColor: role('secondary-container'), color: role('on-secondary-container'), '& svg': { transform: 'rotate(90deg)' } },
})
const More = styled('div')({
  display: 'grid',
  gap: 4,
  padding: '2px 0 10px',
  '& > *': { background: role('surface-container-low'), borderRadius: radius.field, padding: '12px 4px 14px 16px' },
  '& > p': { paddingRight: 16, lineHeight: 1.8 },
  '& > .MuiInputBase-root, & > [data-bare]': { padding: 0, '& .MuiInputBase-root': { background: 'none', padding: '12px 16px', fontSize: '1em', lineHeight: 1.8 } },
})

function GlossDetail({ book, ex, index }: { book: Book; ex: Explaining; index: number }) {
  const { t } = useTranslation(['reader', 'common'])
  const { s } = ex
  const word = s.words[index] as Sentence['words'][number]
  const { draft, meaning } = useWord(book, s, word)
  const phrase = phraseOf(s, word)
  return (
    <Detail data-gloss-detail="" data-testid={ids.reader.glossDetail} data-id={index} data-class={wordClass(word)}>
      <WordInSentence book={book} ex={ex} word={word} meaning={meaning} spots={spotsOf(s, [word])} action={canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}>
        <LookUpWord book={book} s={s} word={word} />
      </WordInSentence>
      {phrase && <Phrase className="phrase-row" book={book} s={s} phrase={phrase} />}
    </Detail>
  )
}

const Sheet = styled('section')({
  position: 'absolute',
  inset: 'auto 0 var(--keyboard,0px)',
  zIndex: 5,
  background: role('paper'),
  boxShadow: elevation.float,
  borderRadius: `${corner.surface}px ${corner.surface}px 0 0`,
  display: 'flex',
  flexDirection: 'column',
  paddingBottom: SAFE_BOTTOM,
  height: 'min(54%,480px,calc(100% - var(--keyboard,0px) - 48px))',
  '&[data-full]': { height: 'calc(100% - var(--keyboard,0px) - max(60px, 9vh))' },
  '& > button': { cursor: 'ns-resize', touchAction: 'none', position: 'relative', height: 24, flex: 'none', width: '100%', display: 'grid', placeItems: 'center', background: 'none', border: 0, padding: 0 },
  '& > button::after': { content: '""', position: 'absolute', inset: '-12px 0 -8px' },
  '& > button::before': { content: '""', width: 38, height: 4, background: role('outline-variant'), borderRadius: corner.tick },
})
const Heading = styled('div')({
  display: 'flex',
  alignItems: 'center',
  flex: 'none',
  margin: '-4px -8px 0 0',
  '& > h2': { flex: 1, fontWeight: 600, fontSize: typeSize.subtitle },
  '& > button::after': { inset: 0 },
})
const ScrollBody = styled('div')({
  overflow: 'hidden auto',
  minHeight: 0,
  flex: 1,
  scrollbarWidth: 'thin',
  overscrollBehavior: 'contain',
  padding: '2px 6px 12px',
  marginInline: -6,
  '& > [lang]': { marginBottom: 8 },
})
const Steps = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  borderTop: `1px solid ${role('outline-variant')}`,
  marginInline: -8,
  flex: 'none',
  '& button': { minHeight: 44 },
})

/** 只拖顶部手柄。滚动解析、选词和输入笔记都不改变面板高度。 */
export function AnalysisSheet(props: InlineProps) {
  const { t } = useTranslation('reader')
  const [full, expand] = useState(false)
  const start = useRef<{ y: number; height: number } | null>(null)
  const moved = useRef(false)
  const noting = useReader((s) => s.noting > 0)
  const expanded = full || noting
  return (
    <Sheet data-analysis-sheet="" data-full={expanded || undefined}>
      <button
        type="button"
        data-testid={ids.reader.sheetHandle}
        aria-expanded={expanded}
        aria-label={t(expanded ? 'shrinkSheet' : 'expandSheet')}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = { y: e.clientY, height: e.currentTarget.parentElement?.offsetHeight ?? 0 }
          moved.current = false
        }}
        onPointerMove={(e) => {
          if (start.current === null) return
          const delta = e.clientY - start.current.y
          if (Math.abs(delta) > 6) moved.current = true
          const sheet = e.currentTarget.parentElement
          if (moved.current && sheet) sheet.style.height = `clamp(120px,${start.current.height - delta}px,calc(92% - var(--keyboard,0px)))`
        }}
        onPointerCancel={(e) => {
          start.current = null
          e.currentTarget.parentElement?.style.removeProperty('height')
        }}
        onPointerUp={(e) => {
          const delta = e.clientY - (start.current?.y ?? e.clientY)
          start.current = null
          e.currentTarget.parentElement?.style.removeProperty('height')
          if (delta > 60 && !expanded) reader.close()
          else if (Math.abs(delta) > 38) {
            if (noting && delta > 0) useReader.setState({ noting: 0 })
            expand(delta < 0)
          }
        }}
        onClick={(e) => {
          if (e.detail && moved.current) return
          if (noting) useReader.setState({ noting: 0 })
          expand(!expanded)
        }}
      />
      <SheetContent key={`${props.s.id}/${props.word}`} {...props} full={expanded} />
    </Sheet>
  )
}

interface InlineProps {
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
}
function SheetContent({ book, auto, s: stored, word, onListen, onListenOnce, onEdit, extra, onStep, full }: InlineProps & { full: boolean }) {
  const { t, i18n } = useTranslation(['reader', 'common'])
  const { showStructure, showGrammar, tap, sentenceAction } = useSettings()
  const ex = useExplain(book, stored, auto ? 'read' : 'paused')
  const { s, asking } = ex
  const [waited] = useState(asking)
  const [picked, setPicked] = useState({ n: word, detail: false })
  const words = useRef<HTMLDivElement>(null)
  const playing = usePlayer((state) => state.playing && state.bookId === book.id)
  useLayoutEffect(() => {
    if (picked.detail) {
      words.current?.parentElement?.querySelector('[data-gloss-detail]')?.scrollIntoView({ block: 'nearest' })
      return
    }
    const el = words.current?.querySelector<HTMLElement>('[data-gloss][data-on]')
    if (el && picked.n === word) el.scrollIntoView({ block: 'nearest' })
  }, [picked.n, picked.detail, word])
  const note = useRef<HTMLTextAreaElement>(null)
  const draft = sentenceDraft(placeOf(book, s))
  const hasNote = useData((x) => x.records.notes.has(draft.id))
  const [had] = useState(hasNote)
  const noting = useReader((x) => x.noting > 0)
  useNoteFocus(note)
  useLayoutEffect(() => {
    if (!noting && !had && !hasNote) return
    const field = note.current
    const body = words.current?.parentElement
    if (!field || !body) return
    // 软键盘挤小面板时，只在面板内滚动到正在写的笔记。
    const observer = new ResizeObserver(() => {
      if (document.activeElement === field) field.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(body)
    return () => observer.disconnect()
  }, [noting, had, hasNote])
  /** 同一个词组里的放在一起 */
  const grouped: { phrase: ReturnType<typeof phraseOf>; list: ReturnType<typeof glosses> }[] = []
  const all = glosses(s)
  const phrases = all.map((g) => (g.word ? phraseOf(s, g.word) : undefined))
  all.forEach((g, i) => {
    // 没有解释的字夹在词组中间，也算在词组里
    const phrase = phrases[i] ?? (!g.word && phrases[i - 1] === phrases[i + 1] ? phrases[i - 1] : undefined)
    const last = grouped.at(-1)
    if (phrase && last?.phrase === phrase) last.list.push(g)
    else grouped.push({ phrase, list: [g] })
  })
  const grow = (change: Parameters<typeof setSettings>[0], opened: boolean) => {
    setSettings(change)
    if (opened) requestAnimationFrame(() => words.current?.parentElement?.querySelector(change.showGrammar ? '[data-opened=grammar]' : '[data-opened=structure]')?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <Root data-testid={ids.reader.analysis} data-id={s.id} role="region" aria-label={t('analysis')} lang={i18n.language}>
      <Heading>
        <h2>{t('sheetTitle')}</h2>
        {playing ? (
          <IconButton testId={ids.reader.listenOnce} size="medium" icon="pause" label={t('bar.pause')} onClick={() => player.stop()} />
        ) : tap !== 'onward' && sentenceAction === 'both' ? (
          <IconButton testId={ids.reader.listen} size="medium" icon="play" label={t('listenFromHere')} onClick={onListen} />
        ) : (
          <IconButton testId={ids.reader.listenOnce} size="medium" icon="speak" label={t('listenOnce')} onClick={onListenOnce} />
        )}
        <SaveSentence book={book} s={s} />
        <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
        <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('collapse')} onClick={reader.close} />
      </Heading>
      <ScrollBody>
        {full && (
          <BookText as="p" lang={book.lang}>
            {s.text}
          </BookText>
        )}
        <Translation ex={ex} lang={book.lang} Line={Line} onWrite={onEdit} extra={extra} />
        <Words ref={words} lang={book.lang.code}>
          {grouped.map(({ phrase, list }) => {
            const cells = list.map(({ word: w, n, text, before, after }) => {
              const whole = (
                <BookText as="b" lang={book.lang}>
                  {before}
                  {text}
                  {after}
                </BookText>
              )
              if (!w)
                return (
                  <Still key={n}>
                    <BookText as="small" lang={book.lang} />
                    {whole}
                  </Still>
                )
              const active = picked.n === n
              const meaning = active ? w.meaning : brief(w.meaning)
              const small = isFunctionWord(w)
              const empty = !meaning && !small && hasLetters(text)
              return (
                <Word
                  key={n}
                  data-testid={ids.reader.gloss}
                  data-id={n}
                  data-gloss={n}
                  data-class={wordClass(w)}
                  data-function={small || undefined}
                  data-roomy={(waited && !small && !phrase) || undefined}
                  data-on={active || undefined}
                  aria-expanded={active && (picked.detail || (ex.trouble === 'key' && !meaning))}
                  onClick={() => {
                    if (playing) player.stop()
                    setPicked(active && (picked.detail || (ex.trouble === 'key' && !meaning)) ? { n: null, detail: false } : { n, detail: true })
                  }}
                >
                  <BookText as="small" lang={book.lang}>
                    {readingOf(w, text)}
                  </BookText>
                  {whole}
                  {(!phrase || (active && meaning)) && <i>{empty && asking ? <Bone width={2.6} /> : meaning}</i>}
                </Word>
              )
            })
            return phrase ? (
              <Together key={phrase.at[0]}>
                <span>{cells}</span>
                <i>{brief(phrase.meaning)}</i>
              </Together>
            ) : (
              cells
            )
          })}
        </Words>
        {picked.n !== null && s.words[picked.n] && (picked.detail || (ex.trouble === 'key' && !s.words[picked.n]?.meaning)) && <GlossDetail book={book} ex={ex} index={picked.n} />}
        <Row>
          {(s.structure || asking) && (
            <Toggle testId={ids.reader.toggleStructure} disabled={!s.structure} icon="chevronRight" aria-expanded={showStructure && !!s.structure} onClick={() => grow({ showStructure: !showStructure }, !showStructure)}>
              {t('structureShort')}
            </Toggle>
          )}
          {(s.grammar.length > 0 || asking) && (
            <Toggle testId={ids.reader.toggleGrammar} disabled={!s.grammar.length} icon="chevronRight" aria-expanded={showGrammar && s.grammar.length > 0} onClick={() => grow({ showGrammar: !showGrammar }, !showGrammar)}>
              {t('grammar')}
            </Toggle>
          )}
        </Row>
        {showStructure && s.structure && (
          <More data-opened="structure">
            <p data-testid={ids.reader.structure}>{s.structure}</p>
          </More>
        )}
        {showGrammar && s.grammar.length > 0 && (
          <More data-opened="grammar">
            {s.grammar.map((g) => (
              <GrammarCard key={g.id} book={book} s={s} point={g} />
            ))}
          </More>
        )}
        {(noting || had || hasNote) && (
          <More>
            <NoteField book={book} s={s} inputRef={note} />
          </More>
        )}
      </ScrollBody>
      <Steps>
        <Button testId={ids.reader.sentencePrevious} icon="chevronLeft" disabled={s.index === 0} onClick={() => onStep(-1)}>
          {t('previousSentence')}
        </Button>
        <Button testId={ids.reader.sentenceNext} iconEnd="chevronRight" disabled={s.index === book.sentences.length - 1} onClick={() => onStep(1)}>
          {t('nextSentence')}
        </Button>
      </Steps>
    </Root>
  )
}
