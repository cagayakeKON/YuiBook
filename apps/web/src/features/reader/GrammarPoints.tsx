import { styled } from '@mui/material/styles'
import type { GrammarPoint } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { type Book, exampleOf, grammarDraft, patternAt, type Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { BookText, Pressable } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { InlineText } from '../inline/index.ts'
import { SaveButton } from '../saving/index.ts'
import { RULE, size } from './look.ts'
import { placeOf } from './parts.tsx'
import { Nothing, Waiting } from './Structure.tsx'
import { type Opened, reader } from './store.ts'
import { wholeWords } from './study.ts'

const Point = styled('li')({
  position: 'relative',
  '& + &': { marginTop: 16, paddingTop: 14, borderTop: `1px solid ${RULE}` },
  '& > p': { margin: 0, fontSize: size(14), lineHeight: 1.85, overflowWrap: 'anywhere', textWrap: 'pretty' },
})
interface Shown {
  span: Opened['span'] | undefined
  /** 在右边一栏里：几节连着，名字用书的颜色分开；手机上单独一页，不用再着色 */
  side: boolean
}
const Name = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '0 12px',
  paddingRight: 40,
  overflowWrap: 'anywhere',
  '& > b': { fontSize: size(18), lineHeight: 1.5, fontWeight: 650, '[data-side] &': { color: role('primary') } },
  '& > span': { fontSize: size(13), lineHeight: 1.5, color: role('on-surface-variant') },
})
const Save = styled(SaveButton)({ position: 'absolute', right: -11, transform: 'translateY(-8px)' })
/** 原句里就是这几个字。点一下，正文里标出来 */
const Here = styled(Pressable)({
  position: 'relative',
  maxWidth: '100%',
  margin: '4px 0 7px',
  padding: '0 6px',
  borderRadius: corner.joint,
  background: `color-mix(in srgb, ${role('primary-container')} 72%, transparent)`,
  color: role('primary'),
  textAlign: 'left',
  '& > span': { fontSize: size(16), lineHeight: 1.7, fontWeight: 500, overflowWrap: 'anywhere' },
  '&[aria-pressed=true]': { background: role('primary-container'), boxShadow: `inset 0 -2px ${role('primary')}` },
  '&::after': { content: '""', position: 'absolute', inset: '-9px -4px' },
})
/** 例句和译文左边一条淡线，和上面的说明分开 */
const Example = styled('div')({
  margin: '10px 0 0',
  paddingLeft: 13,
  borderLeft: `2px solid ${role('outline-variant')}`,
  overflowWrap: 'anywhere',
  '& > q': { display: 'block', fontSize: size(16), lineHeight: 1.7, fontWeight: 500 },
  '& > p': { margin: 0, fontSize: size(13), lineHeight: 1.7, color: role('on-surface-variant') },
})
function Item({ book, s, point, span, side }: { book: Book; s: Sentence; point: GrammarPoint } & Shown) {
  const { t } = useTranslation('reader')
  const { lang } = book
  const found = patternAt(point.title, s.text)
  const here = found && wholeWords(s, found)
  const text = here && s.text.slice(...here)
  const on = !!here && span?.[0] === here[0] && span[1] === here[1]
  const example = point.example ? exampleOf(point.example, lang.code, book.record.explainLang) : null
  return (
    <Point data-testid={ids.reader.grammarItem} data-id={point.id} data-side={side || undefined}>
      <Save draft={grammarDraft(placeOf(book, s), point)} testId={ids.reader.save} size="medium" iconSize={20} label={t('favoriteGrammar')} />
      <Name>
        <BookText as="b" lang={lang}>
          {point.title}
        </BookText>
        <span>{point.meaning}</span>
      </Name>
      {here && text && (
        <Here data-testid={ids.reader.grammarHere} data-id={text} data-on={on || undefined} aria-pressed={on} aria-label={t('study.showInBook', { text })} onClick={() => reader.locate(on ? null : here, 'grammar')}>
          <BookText lang={lang}>
            <InlineText source={{ bookId: book.id, sentence: s }} text={text} from={here[0]} />
          </BookText>
        </Here>
      )}
      {point.detail && <p>{point.detail}</p>}
      {example && (
        <Example>
          <BookText as="q" lang={lang}>
            <InlineText source={{ bookId: book.id, sentence: s }} text={example.source} />
          </BookText>
          {example.translation && <p>{example.translation}</p>}
        </Example>
      )}
    </Point>
  )
}
/** 这一句里的语法，全部写出来，不用一条一条点开 */
export function GrammarPoints({ book, ex, span, side }: { book: Book; ex: Explaining } & Shown) {
  const { t } = useTranslation('reader')
  const { s, asking } = ex
  if (!s.grammar.length) return asking ? <Waiting widths={[42, 88]} /> : <Nothing>{t('study.noGrammar')}</Nothing>
  return (
    <ul>
      {s.grammar.map((g) => (
        <Item key={g.id} book={book} s={s} point={g} span={span} side={side} />
      ))}
    </ul>
  )
}
