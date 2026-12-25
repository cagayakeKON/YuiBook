import { styled } from '@mui/material/styles'
import { type GrammarPoint, wordClass } from '@yuibook/shared'
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, cutting, grammarDraft, type Sentence, setSettings, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, stateLayer, typeSize, wordColors } from '../../theme/index.ts'
import { BookText, Excerpt, Icon, Pressable, SkeletonLines } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { SaveButton } from '../saving/index.ts'
import { placeOf } from './parts.tsx'
import { citations, exampleOf, leadOf, patternAt, wordsWithin } from './study.ts'
import { reveal } from './Vocabulary.tsx'

const RULE = `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`
const Section = styled('section')({ borderTop: RULE, '& > h2': { font: 'inherit', margin: '0 -10px' } })
/** 整条都能点：左边一小段书的颜色，标题，收起时的提要，右边一个箭头 */
const Head = styled(Pressable)({
  ...stateLayer,
  width: '100%',
  minHeight: 54,
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: '14px 10px',
  borderRadius: corner.book,
  '&::before': { content: '""', flex: 'none', width: 4, height: '1.1em', marginTop: '.22em', borderRadius: corner.tick, background: role('primary') },
  '& > svg': { flex: 'none', marginTop: '.05em', color: role('on-surface-variant'), transition: 'transform .16s' },
  '&[aria-expanded=true] > svg': { transform: 'rotate(180deg)' },
  // 标题和提要一行放不下时，提要整个换到下一行
  '& > .title': { flex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 16px', lineHeight: 1.55 },
  '& > .title > b': { fontSize: '1.04em', fontWeight: 600 },
  '&.Mui-focusVisible': { outlineOffset: -2 },
})
/** 提要按短句换行，不从一个词中间断开 */
const Lead = styled('span')({
  fontSize: '.95em',
  color: role('on-surface-variant'),
  '& > span': { display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', '& + span': { marginLeft: 'var(--phrase-gap,0)' } },
  '& b': { marginRight: 10, fontSize: '1.1em', fontWeight: 600, color: role('primary') },
  '& small': { fontSize: typeSize.captionSmall },
})
const Inside = styled('div')({ padding: '0 0 18px' })

interface FoldProps {
  testId: string
  title: string
  open: boolean
  /** 还没有写出来 */
  waiting?: boolean
  lead: ReactNode
  onToggle(): void
  children: ReactNode
}
/** 句子结构、语法各是一段，上下排着。整条标题都能点，两段可以一起展开 */
function Fold({ testId, title, open, waiting, lead, onToggle, children }: FoldProps) {
  const root = useRef<HTMLElement>(null)
  const inside = useId()
  const pressed = useRef(false)
  // 是自己点开的才滚过去，一进来就展开着的不动
  useLayoutEffect(() => {
    if (open && pressed.current && root.current?.lastElementChild) reveal(root.current.lastElementChild as HTMLElement)
    pressed.current = false
  }, [open])
  return (
    <Section ref={root}>
      <h2>
        <Head
          data-testid={testId}
          disabled={!!waiting}
          aria-expanded={open}
          aria-controls={open ? inside : undefined}
          onClick={() => {
            pressed.current = true
            onToggle()
          }}
        >
          <span className="title">
            <b>{title}</b>
            {!open && lead}
          </span>
          {!waiting && <Icon name="chevronDown" size={22} />}
        </Head>
      </h2>
      {open && <Inside id={inside}>{children}</Inside>}
    </Section>
  )
}

const Prose = styled('p')({ lineHeight: 1.8, overflowWrap: 'anywhere', textWrap: 'pretty' })
/** 引号里的原文：用书的字体，按词性着色，一眼看得出说的是上面哪几个字 */
const Quoted = styled(BookText)({ fontWeight: 600, '& > span': { color: `var(--word, ${role('on-surface')})`, ...wordColors() } })
function Citing({ text, s, book }: { text: string; s: Sentence; book: Book }) {
  return citations(text, s.text).map((c, i) =>
    c.at ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
      <Quoted key={i} lang={book.lang}>
        {wordsWithin(s, c.at).map((w, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
          <span key={n} data-class={w.word ? wordClass(w.word) : undefined}>
            {w.text}
          </span>
        ))}
      </Quoted>
    ) : (
      c.text
    ),
  )
}

/** side 是横屏右边那一栏。那里地方大，展开与否另记一份 */
export function Syntax({ book, ex, side }: { book: Book; ex: Explaining; side: boolean }) {
  const { t } = useTranslation('reader')
  const open = useSettings((x) => (side ? x.sideStructure : x.showStructure))
  const { s, asking } = ex
  if (!s.structure && !asking) return null
  const { phrases, more } = leadOf(s.structure, book.lang.width)
  return (
    <Fold
      testId={ids.reader.toggleStructure}
      title={t('structure')}
      open={open && !!s.structure}
      waiting={!s.structure}
      onToggle={() => setSettings(side ? { sideStructure: !open } : { showStructure: !open })}
      lead={
        s.structure ? (
          <Lead data-testid={ids.reader.structureLead} data-more={more || undefined}>
            {phrases.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
              <span key={i} style={/[\x21-\x7e]$/.test(phrases[i - 1] ?? '') ? { marginLeft: '.3em' } : undefined}>
                {p}
              </span>
            ))}
          </Lead>
        ) : (
          <Waiting widths={[72]} />
        )
      }
    >
      <Prose data-testid={ids.reader.structure}>
        <Citing text={s.structure} s={s} book={book} />
      </Prose>
    </Fold>
  )
}
const Waiting = styled(SkeletonLines)({ flex: '1 1 8em', alignSelf: 'center' })

const Point = styled('div')({
  position: 'relative',
  '& + &': { marginTop: 20 },
  '& > p': { lineHeight: 1.75, overflowWrap: 'anywhere', textWrap: 'pretty' },
  '& > button': { position: 'absolute', top: -7, right: -10 },
})
const Name = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '0 14px',
  paddingRight: 44,
  marginBottom: 2,
  overflowWrap: 'anywhere',
  '& > b': { fontSize: '1.24em', lineHeight: 1.5, fontWeight: 600, color: role('primary') },
})
/** 例句和译文左边一条淡线，和上面的说明分开 */
const Example = styled('div')({
  marginTop: 8,
  paddingLeft: 14,
  boxShadow: `inset 3px 0 color-mix(in srgb, ${role('primary')} 30%, transparent)`,
  overflowWrap: 'anywhere',
  '& > q': { display: 'block', fontSize: '1.06em', lineHeight: 1.75, fontWeight: 500 },
  '& > p': { fontSize: '.94em', lineHeight: 1.6, color: role('on-surface-variant') },
})
function GrammarItem({ book, s, point }: { book: Book; s: Sentence; point: GrammarPoint }) {
  const { t } = useTranslation('reader')
  const { lang } = book
  const here = patternAt(point.title, s.text)
  const example = point.example ? exampleOf(point.example, lang.code, book.record.explainLang) : null
  const cut = here && cutting(s.text, here, lang.space)
  return (
    <Point data-testid={ids.reader.grammarItem} data-id={point.id}>
      <Name>
        <BookText as="b" lang={lang}>
          {point.title}
        </BookText>
        <span>{point.meaning}</span>
      </Name>
      <SaveButton draft={grammarDraft(placeOf(book, s), point)} testId={ids.reader.save} size="medium" label={t('favoriteGrammar')} />
      {cut && <Excerpt testId={ids.reader.grammarHere} cutting={cut} lang={lang} spoken={t('written', { text: cut.text })} />}
      {point.detail && <p>{point.detail}</p>}
      {example && (
        <Example>
          <BookText as="q" lang={lang}>
            {example.source}
          </BookText>
          {example.translation && <p>{example.translation}</p>}
        </Example>
      )}
    </Point>
  )
}
export function Grammar({ book, ex, side }: { book: Book; ex: Explaining; side: boolean }) {
  const { t } = useTranslation('reader')
  const open = useSettings((x) => (side ? x.sideGrammar : x.showGrammar))
  const { s } = ex
  const [first] = s.grammar
  if (!first) return null
  return (
    <Fold
      testId={ids.reader.toggleGrammar}
      title={t('grammar')}
      open={open}
      onToggle={() => setSettings(side ? { sideGrammar: !open } : { showGrammar: !open })}
      lead={
        <Lead data-testid={ids.reader.grammarLead}>
          <BookText as="b" lang={book.lang}>
            {first.title}
          </BookText>
          <span>{first.meaning}</span>
          {s.grammar.length > 1 && <small> {t('grammarCount', { count: s.grammar.length })}</small>}
        </Lead>
      }
    >
      {s.grammar.map((g) => (
        <GrammarItem key={g.id} book={book} s={s} point={g} />
      ))}
    </Fold>
  )
}
