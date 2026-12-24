import { type CSSObject, styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, brief, glosses, hasLetters, phraseOf, type Sentence, sentenceDraft, setSettings, useData, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, fonts, radius, role, wordColors } from '../../theme/index.ts'
import { Bone, BookText, Button, Gloss, GlossRow, GlossText, IconButton } from '../../ui/index.ts'
import { type Explaining, useExplain } from '../explain/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { canSave, GrammarCard, LookUpWord, NoteField, Phrase, placeOf, readingOf, SaveSentence, Translation, useWord, WordLink, WordMeaning, WordTags } from './parts.tsx'
import { reader, useReader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

const Root = styled('div')({
  margin: '.6em calc(8px - var(--pad)) .8em',
  padding: '12px max(12px,calc(var(--pad) - 14px)) 8px',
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
const Words = styled(GlossRow)({ gap: '4px 0', margin: '0 -5px' })
const cell: CSSObject = {
  padding: '4px 6px 5px',
  minWidth: 30,
  '--gloss-reading': '13px',
  '--gloss-text': 'calc(var(--font) * 1.08)',
  '--gloss-meaning': 'max(14px,calc(var(--panel-font) * .86))',
  '& > i': { maxWidth: '6.2em' },
  '&:not([data-function]) > i': { color: role('on-surface') },
  // 正在查时先留一点宽，意思填上以后不容易换行
  '&[data-roomy]': { minWidth: 'calc(var(--panel-font) * 3.4)' },
}
const Word = styled(Gloss)(cell)
const Still = styled(GlossText)(cell)
/** 词组：几个词下面画一条线，合起来写一个意思 */
const Together = styled('span')({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  '& > span': { display: 'flex', flexWrap: 'wrap' },
  '& > i': { alignSelf: 'stretch', margin: '-5px 7px 7px', paddingTop: 1, borderTop: `2px solid ${role('outline-variant')}`, textAlign: 'center', fontSize: 'max(14px,calc(var(--panel-font) * .86))', lineHeight: 1.36 },
})
const Detail = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  alignItems: 'start',
  marginTop: 10,
  padding: '14px 6px 14px 18px',
  borderRadius: radius.field,
  background: role('primary-container'),
  color: role('on-primary-container'),
  '--icon-fg': 'currentColor',
  '--pressed-fg': 'currentColor',
  ...wordColors(),
  '& .word': { fontSize: '1.25em', lineHeight: 1.4, marginRight: 8, color: 'var(--word, inherit)', '& > b': { fontWeight: 600 } },
  '& small': { fontSize: '.9em', lineHeight: 1.5 },
  '& p > small': { display: 'block' },
  '& > span': { display: 'flex' },
  '& > .phrase-row': { gridColumn: '1/-1', marginTop: 10, paddingTop: 10, borderTop: '1px solid color-mix(in srgb, currentColor 22%, transparent)' },
})
const Line = styled('div')({ fontSize: '1.12em', lineHeight: 1.65, fontWeight: 500, marginTop: 12 })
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
  const text = s.text.slice(...word.at)
  const { draft, meaning } = useWord(book, s, word)
  const reading = readingOf(word, text)
  const phrase = phraseOf(s, word)
  return (
    <Detail data-testid={ids.reader.glossDetail} data-id={index} data-class={wordClass(word)}>
      <div>
        <WordLink className="word" book={book} s={s} word={word} text={text} />
        {reading && (
          <BookText as="small" lang={book.lang}>
            {reading}
          </BookText>
        )}
        <p>
          <WordMeaning ex={ex} book={book} word={word} meaning={meaning} />
          <WordTags book={book} word={word} text={text} />
        </p>
        <LookUpWord book={book} s={s} word={word} />
      </div>
      <span>
        <SpeakButton testId={ids.reader.speakWord} clip={{ text, lang: book.lang.code, reading, unusual: !!word.dictionaryReading }} />
        {canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
      </span>
      {phrase && <Phrase className="phrase-row" book={book} s={s} phrase={phrase} />}
    </Detail>
  )
}

/** 竖屏：解析在原句的位置展开，不用在两个地方来回看 */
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
  onGrow(): void
}
export function InlineAnalysis({ book, auto, s: stored, word, onListen, onListenOnce, onEdit, extra, onGrow }: InlineProps) {
  const { t, i18n } = useTranslation(['reader', 'common'])
  const { showStructure, showGrammar, tap } = useSettings()
  const ex = useExplain(book, stored, auto ? 'read' : 'paused')
  const { s, asking } = ex
  const [waited] = useState(asking)
  const [picked, setPicked] = useState({ n: word, detail: false })
  const note = useRef<HTMLTextAreaElement>(null)
  const draft = sentenceDraft(placeOf(book, s))
  const hasNote = useData((x) => x.records.notes.has(draft.id))
  const [had] = useState(hasNote)
  const noting = useReader((x) => x.noting > 0)
  useNoteFocus(note, onGrow)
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
    if (opened) requestAnimationFrame(onGrow)
  }
  return (
    <Root data-inline="" data-testid={ids.reader.analysis} data-id={s.id} role="region" aria-label={t('analysis')} lang={i18n.language}>
      <Words lang={book.lang.code}>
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
            const meaning = brief(w.meaning)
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
                data-on={picked.n === n || undefined}
                aria-expanded={picked.n === n && picked.detail}
                onClick={() => setPicked(picked.n === n && picked.detail ? { n: null, detail: false } : { n, detail: true })}
              >
                <BookText as="small" lang={book.lang}>
                  {readingOf(w, text)}
                </BookText>
                {whole}
                {!phrase && <i>{empty && asking ? <Bone width={2.6} /> : small && meaning.length > 3 ? '' : meaning}</i>}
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
      {picked.detail && picked.n !== null && <GlossDetail book={book} ex={ex} index={picked.n} />}
      <Translation ex={ex} lang={book.lang} Line={Line} onWrite={onEdit} extra={extra} />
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
        <span>
          {/* 放得下一个按钮：点一句时没有做的那一种。另一种在“更多”里 */}
          {tap === 'once' ? <IconButton testId={ids.reader.listen} size="medium" icon="play" label={t('listenFromHere')} onClick={onListen} /> : <IconButton testId={ids.reader.listenOnce} size="medium" icon="speak" label={t('listenOnce')} {...(tap === 'quiet' ? { tone: 'accent' } : {})} onClick={onListenOnce} />}
          <SaveSentence book={book} s={s} />
          <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
          <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('collapse')} onClick={reader.close} />
        </span>
      </Row>
      {showStructure && s.structure && (
        <More>
          <p data-testid={ids.reader.structure}>{s.structure}</p>
        </More>
      )}
      {showGrammar && s.grammar.length > 0 && (
        <More>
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
    </Root>
  )
}
