import { type CSSObject, styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, brief, glosses, type Sentence, sentenceDraft, setSettings, useData, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { fonts, radius, role, wordColors } from '../../theme/index.ts'
import { BookText, Button, Gloss, GlossRow, GlossText, IconButton } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { GrammarCard, NoteField, placeOf, readingOf, SaveSentence, Translation, useWord, WordLink, WordTags } from './parts.tsx'
import { reader, useReader } from './store.ts'
import { useNoteFocus } from './useNoteFocus.ts'

const Root = styled('div')({
  margin: '.6em calc(8px - var(--pad)) .8em',
  padding: '12px max(12px,calc(var(--pad) - 14px)) 8px',
  borderRadius: 24,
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
}
const Word = styled(Gloss)(cell)
const Still = styled(GlossText)(cell)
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
})
const Line = styled('p')({ fontSize: '1.12em', lineHeight: 1.65, fontWeight: 500, marginTop: 12 })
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

function GlossDetail({ book, s, index }: { book: Book; s: Sentence; index: number }) {
  const { t } = useTranslation(['reader', 'common'])
  const word = s.words[index] as Sentence['words'][number]
  const text = s.text.slice(...word.at)
  const { draft, meaning } = useWord(book, s, word)
  const reading = readingOf(word, text)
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
          {meaning || t('unknownWord')}
          <WordTags book={book} word={word} text={text} />
        </p>
      </div>
      <span>
        <SpeakButton testId={ids.reader.speakWord} clip={{ text, lang: book.lang.code, reading, unusual: !!word.dictionaryReading }} />
        {word.meaning && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
      </span>
    </Detail>
  )
}

/** 竖屏：解析在原句的位置展开，不用在两个地方来回看 */
interface InlineProps {
  book: Book
  s: Sentence
  word: number | null
  onListen(): void
  onListenOnce(): void
  onEdit(): void
  onGrow(): void
}
export function InlineAnalysis({ book, s, word, onListen, onListenOnce, onEdit, onGrow }: InlineProps) {
  const { t, i18n } = useTranslation(['reader', 'common'])
  const { showStructure, showGrammar, tap } = useSettings()
  const [picked, setPicked] = useState({ n: word, detail: false })
  const note = useRef<HTMLTextAreaElement>(null)
  const draft = sentenceDraft(placeOf(book, s))
  const hasNote = useData((x) => x.records.notes.has(draft.id))
  const [had] = useState(hasNote)
  const noting = useReader((x) => x.noting > 0)
  useNoteFocus(note, onGrow)
  const grow = (change: Parameters<typeof setSettings>[0], opened: boolean) => {
    setSettings(change)
    if (opened) requestAnimationFrame(onGrow)
  }
  return (
    <Root data-inline="" data-testid={ids.reader.analysis} data-id={s.id} role="region" aria-label={t('analysis')} lang={i18n.language}>
      <Words lang={book.lang.code}>
        {glosses(s).map(({ word: w, n, text, before, after }) => {
          if (!w)
            return (
              <Still key={n}>
                <BookText as="small" lang={book.lang} />
                <BookText as="b" lang={book.lang}>
                  {before}
                  {text}
                  {after}
                </BookText>
              </Still>
            )
          const meaning = brief(w.meaning)
          const small = isFunctionWord(w)
          return (
            <Word
              key={n}
              data-testid={ids.reader.gloss}
              data-id={n}
              data-gloss={n}
              data-class={wordClass(w)}
              data-function={small || undefined}
              data-on={picked.n === n || undefined}
              aria-expanded={picked.n === n && picked.detail}
              onClick={() => setPicked(picked.n === n && picked.detail ? { n: null, detail: false } : { n, detail: true })}
            >
              <BookText as="small" lang={book.lang}>
                {readingOf(w, text)}
              </BookText>
              <BookText as="b" lang={book.lang}>
                {before}
                {text}
                {after}
              </BookText>
              <i>{small && meaning.length > 3 ? '' : meaning}</i>
            </Word>
          )
        })}
      </Words>
      {picked.detail && picked.n !== null && <GlossDetail book={book} s={s} index={picked.n} />}
      <Translation s={s} onAdd={onEdit}>
        {(text) => <Line data-testid={ids.reader.translation}>{text}</Line>}
      </Translation>
      <Row>
        {s.structure && (
          <Toggle testId={ids.reader.toggleStructure} icon="chevronRight" aria-expanded={showStructure} onClick={() => grow({ showStructure: !showStructure }, !showStructure)}>
            {t('structureShort')}
          </Toggle>
        )}
        {s.grammar.length > 0 && (
          <Toggle testId={ids.reader.toggleGrammar} icon="chevronRight" aria-expanded={showGrammar} onClick={() => grow({ showGrammar: !showGrammar }, !showGrammar)}>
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
