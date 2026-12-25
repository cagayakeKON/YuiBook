import { styled } from '@mui/material/styles'
import { wordClass } from '@yuibook/shared'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { useWordTables, wordFacts } from '../../engine/text/facts.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { corner, role, wordColors } from '../../theme/index.ts'
import { BookText, Pressable, SkeletonLines } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { PICKED, RULE, size } from './look.ts'
import { type Opened, reader } from './store.ts'
import { citations, glossOf, segmentsOf, type Tail, wordsWithin } from './study.ts'

const Summary = styled('p')({ margin: 0, fontSize: size(14), lineHeight: 1.85, overflowWrap: 'anywhere', textWrap: 'pretty' })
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

/** 说到的几段从上到下排着，左边一条细线连着：是哪一段在前，哪一段在后 */
const Timeline = styled('ul')({
  position: 'relative',
  margin: '4px -8px 0',
  '&::before': { content: '""', position: 'absolute', top: 22, bottom: 40, left: 17, width: 1, background: role('outline-variant') },
  '& button': { position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', columnGap: 10, alignItems: 'baseline', width: '100%', minHeight: 44, padding: '7px 9px 8px 35px', borderRadius: corner.chip, textAlign: 'left', color: role('on-surface') },
  '&[data-roles] button': { gridTemplateColumns: '63px minmax(0,1fr)' },
  '& button::before': { content: '""', position: 'absolute', top: 17, left: 14, width: 7, height: 7, borderRadius: '50%', background: role('paper'), boxShadow: `inset 0 0 0 1.5px ${role('outline-variant')}` },
  '& button[aria-pressed=true]::before': { background: role('primary'), boxShadow: `0 0 0 3px ${role('primary-container')}` },
  '& .role': { gridColumn: 1, color: role('on-surface-variant') },
  '&[data-roles] .segment': { gridColumn: 2 },
})
/** 手机上不画那条线，作用写在右边 */
const Rows = styled('ul')({
  margin: '6px -8px 0',
  '& > li + li': { borderTop: `1px solid ${RULE}` },
  '& > li:has([aria-pressed=true]), & > li:has([aria-pressed=true]) + li': { borderTopColor: 'transparent' },
  '& button': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', columnGap: 12, alignItems: 'baseline', width: '100%', minHeight: 48, padding: '11px 8px', textAlign: 'left', color: role('on-surface') },
  '& button[aria-pressed=true]': { borderRadius: corner.chip, boxShadow: `inset 3px 0 ${role('primary')}` },
  '& .segment': { gridColumn: 1, gridRow: 1 },
  '& .role': { gridColumn: 2, gridRow: 1, maxWidth: '8em', textAlign: 'right', color: role('primary') },
})
const Part = styled(Pressable)({
  '&[aria-pressed=true]': { background: PICKED },
  '& .segment': { minWidth: 0, '& > span': { fontSize: size(16), lineHeight: 1.65, fontWeight: 600, overflowWrap: 'anywhere' }, '& > small': { display: 'block', fontSize: size(13), lineHeight: 1.5, color: role('on-surface-variant'), overflowWrap: 'anywhere' } },
  '&[aria-pressed=true] .segment > span': { color: role('primary') },
  '& .role': { fontSize: size(12), lineHeight: 1.45, overflowWrap: 'anywhere' },
  '&[aria-pressed=true] .role': { color: role('primary') },
})
export const Waiting = styled(SkeletonLines)({ padding: '6px 0' })
export const Nothing = styled('p')({ margin: 0, padding: '6px 0', fontSize: size(14), lineHeight: 1.7, color: role('on-surface-variant') })

/** 这一段最后一个词的叫法：て形、持续，或者名词、词组。几个词连着、又没有变形的，说不准就不写 */
function callOf(lang: string, native: string, tail: Tail | null): string {
  if (!tail) return ''
  const terms = termsOf(lang, native)
  if (tail === 'phrase') return terms.word({ pos: 'X', type: 'phrase' })
  const { lemma, lemmaReading, pos, type, form } = tail.word
  const facts = wordFacts(lang, { lemma, reading: lemmaReading, pos, type, form })
  return terms.form({ pos, form: facts.form ?? form }) || (tail.alone ? terms.word({ pos, type: facts.type ?? type }) : '')
}

/**
 * 句子结构：先是说明，再把说明里提到的几段原文一条一条排出来。点一条，正文里标出那几个字，再点放开。
 * 每一段的意思、作用用的是这一句已经有的解释，没有的就空着，不为它再问 AI。
 */
export function Structure({ book, ex, span, side }: { book: Book; ex: Explaining; span: Opened['span'] | undefined; side: boolean }) {
  const { t } = useTranslation('reader')
  const { s, asking } = ex
  const native = book.record.explainLang
  // 词表读进来以后，变形的叫法才查得到
  const table = useWordTables((x) => x[book.lang.code])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 见上
  const parts = useMemo(
    () =>
      segmentsOf(s.structure, s).map((at) => {
        const { meaning, role: does, tail } = glossOf(s, at)
        return { at, meaning, does: does || callOf(book.lang.code, native, tail) }
      }),
    [s, book.lang.code, native, table],
  )
  if (!s.structure) return asking ? <Waiting widths={[88, 64]} /> : <Nothing>{t('study.noStructure')}</Nothing>
  const List = side ? Timeline : Rows
  return (
    <>
      <Summary data-testid={ids.reader.structure}>
        <Citing text={s.structure} s={s} book={book} />
      </Summary>
      {parts.length > 0 && (
        <List data-roles={parts.some((p) => p.does) || undefined}>
          {parts.map(({ at, meaning, does }) => {
            const on = span?.[0] === at[0] && span[1] === at[1]
            const text = s.text.slice(...at)
            return (
              <li key={at.join('-')}>
                <Part data-testid={ids.reader.structurePart} data-id={text} data-on={on || undefined} aria-pressed={on} onClick={() => reader.locate(on ? null : at, 'structure')}>
                  {does && <span className="role">{does}</span>}
                  <span className="segment">
                    <BookText lang={book.lang}>{text}</BookText>
                    {meaning && <small>{meaning}</small>}
                  </span>
                </Part>
              </li>
            )
          })}
        </List>
      )}
    </>
  )
}
