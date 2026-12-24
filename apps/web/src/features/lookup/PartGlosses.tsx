import { type CSSObject, styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { brief, hasLetters, type PartView, partRef, type ResultView, resolveResult, useData } from '../../data/index.ts'
import { usePosLabel } from '../../i18n/pos.ts'
import { ids } from '../../testids.ts'
import { fonts, radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { Bone, BookText, Gloss, GlossRow, GlossText, IconButton } from '../../ui/index.ts'
import { SaveButton } from '../saving/index.ts'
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
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  marginTop: 'var(--detail-top,20px)',
  padding: '16px 12px 16px 20px',
  borderRadius: radius.field,
  fontSize: typeSize.body,
  lineHeight: '26px',
  ...wordColors(),
  background: `var(--word-container, ${role('surface-container-low')})`,
  '& > div': { flex: 1 },
  '& b': { fontSize: typeSize.titleLarge, lineHeight: '34px', fontWeight: 600, color: `var(--word, ${role('on-surface')})` },
  '& small': { fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') },
  '& b + small': { marginLeft: 12 },
})
/** 点开的那个词 */
export function PartDetail({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const label = usePosLabel()
  const open = useOpenResult()
  const picked = useLookup((s) => s.part)
  const state = useData((s) => s)
  const part = r.parts.find((p) => p.n === picked)
  if (!part || !hasLetters(part.text)) return null
  const ref = partRef(state, r, part)
  const draft = resolveResult(state, ref)?.draft
  const pos = label(part, r.lang)
  const same = part.lemma === part.text
  return (
    <Detail data-testid={ids.lookup.partDetail} data-id={part.n} data-class={wordClass(part)}>
      <div>
        <p>
          <BookText as="b" lang={r.lang}>
            {part.lemma}
          </BookText>
          {same && part.reading && (
            <BookText as="small" lang={r.lang}>
              {part.reading}
            </BookText>
          )}
        </p>
        {part.meaning && <p>{part.meaning}</p>}
        <small>{same ? pos : t('wordForm', { pos, text: part.text })}</small>
      </div>
      <IconButton testId={ids.lookup.partOpen} icon="ask" size="medium" label={t('action.lookUpWord')} onClick={() => open(ref)} />
      {!isFunctionWord(part) && draft && <SaveButton draft={draft} testId={ids.lookup.partSave} size="medium" label={t('action.favoriteWord')} />}
    </Detail>
  )
}
