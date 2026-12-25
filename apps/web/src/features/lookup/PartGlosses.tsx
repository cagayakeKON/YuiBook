import { type CSSObject, styled } from '@mui/material/styles'
import { language, NATIVE } from '@yuibook/languages'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { brief, hasLetters, type PartView, partRef, type ResultView, resolveResult, spotsOf, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { fonts, radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { Bone, BookText, Gloss, GlossRow, GlossText, IconButton } from '../../ui/index.ts'
import { SaveButton } from '../saving/index.ts'
import { WordFace } from '../word/index.ts'
import { lookup, useLookup } from './store.ts'
import { useOpenResult } from './useOpenResult.ts'

const Row = styled(GlossRow)(({ theme }) => ({
  '--gloss-line': '1.4',
  '&[data-spaced]': { alignItems: 'flex-start', '& > *': { paddingInline: 5, minWidth: 0 }, '& > * > b': { overflowWrap: 'anywhere', textWrap: 'balance', textAlign: 'center' }, '& > * > small:empty': { display: 'none' }, '& > * > i': { overflowWrap: 'anywhere' } },
  [theme.containerQueries('page').down(560)]: { '&[data-spaced]': { '--gloss-text': 'clamp(19px,6cqi,24px)', gap: '10px 2px', '& > [data-follow]': { maxWidth: 'calc(100% - 28%)' } } },
  gap: 'var(--gloss-gap,18px 4px)',
  margin: 'var(--gloss-top,0) -8px 0',
  [theme.containerQueries('page').up(1500)]: { '--gloss-meaning': '16px' },
}))
const cell: CSSObject = { padding: '4px 8px 6px', minWidth: 36, maxWidth: '100%', '& > b': { whiteSpace: 'normal' }, '& > i': { maxWidth: '7em' }, '&[data-plain] > small': { fontFamily: fonts.ui } }
const Item = styled(Gloss)(cell)
const Still = styled(GlossText)(cell)
type Part = Pick<PartView, 'n' | 'text' | 'before' | 'after' | 'reading' | 'meaning' | 'pos' | 'type' | 'bare'>

/** 逐词对照。live 时点一个词看它的解释，不然只是给人看的 */
export function PartGlosses({ parts, lang: code, live = false, fromBook = false, asking = false }: { parts: Part[]; lang: string; live?: boolean; fromBook?: boolean; asking?: boolean }) {
  const lang = language(code)
  const on = useLookup((s) => s.part)
  return (
    <Row lang={code} data-spaced={lang.space ? '' : undefined}>
      {parts.map((p, index) => {
        const small = isFunctionWord(p)
        const meaning = brief(p.meaning)
        const look = { 'data-follow': index === 1 && (parts[0]?.text.length ?? 0) < 5 && p.text.includes(' ') ? '' : undefined, 'data-class': wordClass(p), 'data-plain': lang.readingAbove ? undefined : '' }
        const inside = (
          <>
            <BookText as="small" lang={lang}>
              {p.reading !== p.text ? p.reading : ''}
            </BookText>
            <BookText as="b" lang={lang}>
              {p.before}
              {p.text}
              {p.after}
            </BookText>
            <i>{small && fromBook && p.meaning.length > 3 ? '' : meaning || (asking && !small && p.pos !== 'X' ? <Bone width={2.4} /> : '')}</i>
          </>
        )
        if (!live || p.bare)
          return (
            <Still key={p.n} {...look}>
              {inside}
            </Still>
          )
        return (
          <Item key={p.n} {...look} data-testid={ids.lookup.part} data-id={p.n} data-on={on === p.n || undefined} aria-expanded={on === p.n} onClick={() => lookup.togglePart(p.n)}>
            {inside}
          </Item>
        )
      })}
    </Row>
  )
}

const Detail = styled('div')({
  marginTop: 'var(--detail-top,20px)',
  padding: '12px 20px 16px',
  borderRadius: radius.field,
  fontSize: typeSize.body,
  lineHeight: '26px',
  ...wordColors(),
  background: `var(--word-container, ${role('surface-container-low')})`,
  '--word-size': `${typeSize.titleLarge}px`,
  '--mark-bg': role('paper'),
  '& > div > div:first-of-type > button:last-of-type': { marginRight: -10 },
})
/** 点开的那个词 */
export function PartDetail({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const open = useOpenResult()
  const picked = useLookup((s) => s.part)
  const state = useData((s) => s)
  const part = r.parts.find((p) => p.n === picked)
  if (!part || !hasLetters(part.text)) return null
  const ref = partRef(state, r, part)
  const draft = resolveResult(state, ref)?.draft
  const { lemma, reading, pos, type, form, meaning } = part
  // 书里的词记着自己在哪里。AI 拆开的没有，按顺序找
  const from = r.parts.slice(0, r.parts.indexOf(part)).reduce((at, p) => Math.max(at, r.query.indexOf(p.text, at) + p.text.length), 0)
  const start = part.at?.[0] ?? r.query.indexOf(part.text, from)
  const said = part.lemmaReading ?? (lemma === part.text ? reading : undefined)
  const word: Word = { at: [start, start + part.text.length], lemma, pos, meaning, note: '', ...(reading && { reading }), ...(said && { lemmaReading: said }), ...(type && { type }), ...(form && { form }) }
  return (
    <Detail data-testid={ids.lookup.partDetail} data-id={part.n} data-class={wordClass(part)}>
      <WordFace
        lang={language(r.lang)}
        native={r.explainLang ?? NATIVE}
        word={word}
        name={
          <span className="word">
            <BookText as="b" lang={r.lang}>
              {lemma}
            </BookText>
          </span>
        }
        meaning={meaning}
        spots={start < 0 ? [] : spotsOf({ text: r.query }, [word])}
        speakId={ids.lookup.partSpeak}
        action={
          <>
            <IconButton testId={ids.lookup.partOpen} icon="ask" size="medium" label={t('action.lookUpWord')} onClick={() => open(ref, true)} />
            {!isFunctionWord(part) && draft && <SaveButton draft={draft} testId={ids.lookup.partSave} size="medium" label={t('action.favoriteWord')} />}
          </>
        }
      />
    </Detail>
  )
}
