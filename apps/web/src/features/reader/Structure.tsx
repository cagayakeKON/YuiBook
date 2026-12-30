import { styled } from '@mui/material/styles'
import { syntaxOf, wordClass } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, wordColors } from '../../theme/index.ts'
import { BookText, Pressable, SkeletonLines } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { InlineText } from '../inline/index.ts'
import { PICKED, size } from './look.ts'
import { partSpans } from './partSpans.ts'
import { type Opened, reader } from './store.ts'
import { citations, wordsWithin } from './study.ts'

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
            <InlineText source={{ bookId: book.id, sentence: s }} text={w.text} />
          </span>
        ))}
      </Quoted>
    ) : (
      c.text
    ),
  )
}

/** 按原文顺序排列短语与成分，点击时同时指出修饰的目标 */
const Parts = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: '6px 2px', marginBottom: 10 })
const Part = styled(Pressable)({
  display: 'block',
  maxWidth: '100%',
  minWidth: 44,
  minHeight: 44,
  padding: '4px 3px',
  borderRadius: corner.small,
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
  fontSize: size(16),
  '& small': { display: 'block', color: role('on-surface-variant'), fontSize: size(12) },
  '&[aria-pressed=true], &[data-target]': { background: PICKED },
})
export const Waiting = styled(SkeletonLines)({ padding: '6px 0' })
export const Nothing = styled('p')({ margin: 0, padding: '6px 0', fontSize: size(14), lineHeight: 1.7, color: role('on-surface-variant') })

export function Structure({ book, ex, span }: { book: Book; ex: Explaining; span: Opened['span'] | undefined; side: boolean }) {
  const { t } = useTranslation('reader')
  const { s, asking } = ex

  const pieces = syntaxOf(s.text, s.syntax)
  const spans = pieces && partSpans(pieces.map((p) => p.text))
  const parts = pieces?.map((p, i) => ({ ...p, at: spans?.[i] ?? ([0, 0] as [number, number]) }))
  const active = parts?.find((p) => span?.[0] === p.at[0] && span[1] === p.at[1])
  return (
    <>
      <Parts data-testid={ids.reader.structureSource}>
        {parts ? (
          parts.map((p, i) => (
            <Part key={p.at[0]} data-testid={ids.reader.structurePart} data-id={p.text} data-target={active?.target === i + 1 || undefined} aria-pressed={active === p} onClick={() => reader.locate(active === p ? null : p.at, 'structure')}>
              <BookText lang={book.lang}>
                <InlineText source={{ bookId: book.id, sentence: s }} text={s.text.slice(...p.at)} from={p.at[0]} />
              </BookText>
              <small>{p.role}</small>
            </Part>
          ))
        ) : (
          <BookText lang={book.lang}>
            <InlineText source={{ bookId: book.id, sentence: s }} text={s.text} zoom />
          </BookText>
        )}
      </Parts>
      {s.structure ? (
        <Summary data-testid={ids.reader.structure}>
          <Citing text={s.structure} s={s} book={book} />
        </Summary>
      ) : asking ? (
        <Waiting widths={[88, 64]} />
      ) : (
        <Nothing>{t('study.noStructure')}</Nothing>
      )}
    </>
  )
}
