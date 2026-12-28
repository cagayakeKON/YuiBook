import { styled } from '@mui/material/styles'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { setWordColumns, useWordColumns, type WordColumns } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'
import { cell, hovered, PICKED, RULE, size } from './look.ts'
import { type CellParts, Cells, type useEntries, type VocabularyProps } from './words.tsx'

const Choice = styled('div')({
  minWidth: 0,
  display: 'flex',
  gap: 3,
  '& > button': { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 62, minHeight: 32, padding: '0 9px', borderRadius: corner.chip, fontSize: size(12.5), fontWeight: 450, letterSpacing: '.02em', whiteSpace: 'nowrap', color: role('on-surface-variant') },
  '& > button[aria-pressed=true]': { background: PICKED, color: role('primary'), fontWeight: 600 },
  // 文字很长的语言写不下时用省略号
  '& > button > span:last-of-type': { overflow: 'hidden', textOverflow: 'ellipsis' },
  // 看着小，上下多出来的一点也点得到。手指用时也不长高：选中的底色只是一小块，不压过旁边的标题
  '& > button::after': { content: '""', position: 'absolute', inset: '-7px 0' },
  '@media (pointer: coarse)': { '& > button': { minWidth: 66 } },
})
const ALL: readonly WordColumns[] = [1, 2]
/** 词语排一栏还是两栏。只管这里，和收藏的栏数没有关系 */
export function ColumnChoice() {
  const { t } = useTranslation('reader')
  const columns = useWordColumns((x) => x.columns)
  return (
    <Choice role="group" aria-label={t('study.columns')}>
      {ALL.map((n) => (
        <Pressable key={n} data-testid={ids.reader.wordColumns} data-id={n} aria-pressed={columns === n} onClick={() => setWordColumns(n)}>
          <Icon name={n === 1 ? 'oneColumn' : 'twoColumns'} size={16} />
          <span>{t(n === 1 ? 'study.one' : 'study.two')}</span>
        </Pressable>
      ))}
    </Choice>
  )
}

const Lines = styled('ul')({ margin: '0 -8px', paddingBottom: 12 })
/** 一栏：左边是读音和原形，右边是意思，意思都从同一个地方写起，像词典的一条 */
const Line = styled('li')(cell, hovered, {
  minHeight: 56,
  borderRadius: corner.pillSmall,
  '&:not(:first-of-type)::before': { content: '""', position: 'absolute', inset: '0 8px auto', height: 1, background: RULE },
  '&[data-on]': { background: PICKED },
  '&[data-on]::before, &[data-on] + &::before': { opacity: 0 },
  '& > .pick': { display: 'grid', gridTemplateColumns: 'clamp(81px,24cqi,132px) minmax(0,1fr)', alignItems: 'start', gap: 12, minHeight: 56, padding: '7px calc(var(--key) * 3 + 2px) 7px 8px' },
  '&[data-below] > .pick': { gridTemplateColumns: 'minmax(0,.97fr) minmax(0,1fr)', paddingBlock: 9 },
  '& > .sound': { top: 'calc(50% - max(38px,var(--key)) / 2)', right: 0 },
  '& > .acts': { top: 'calc(50% - max(38px,var(--key)) / 2)', right: 'var(--key)' },
  '& .kept': { top: 'calc(50% - 9px)', right: 'calc(var(--key) * 1.5 - 9px)' },
  '&[data-on] .lemma': { textDecoration: `underline 1.5px`, textUnderlineOffset: 4 },
  '& .meaning': { display: 'block', fontSize: size(14.5), lineHeight: 1.48 },
  '& .fine': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '3px 8px', marginTop: 2, '&:empty': { display: 'none' } },
  // 音标写在下面的语言，标签跟在意思后面，变形写在下一行
  '&[data-below] .brief': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '3px 7px', '& > .meaning': { fontSize: size(14) }, '& > .fine': { display: 'contents' }, '& .form': { flexBasis: '100%' } },
  // 一栏里标签不垫底色，只留词性的颜色
  '&& [data-tinted]': { padding: 0, fontSize: size(12), background: 'none', color: `color-mix(in srgb, var(--word, ${role('on-surface-variant')}) 73%, ${role('on-surface-variant')})` },
})
const Duo = styled('ul')({ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '5px 9px', margin: '0 -8px', paddingBottom: 12 })
/** 两栏：读音、原形和标签在上面，意思在下面。写长了在格子里换行，不占到旁边去 */
const Cell = styled('li')(cell, hovered, {
  minHeight: 'max(79px,calc(var(--key) * 2))',
  borderRadius: corner.pillSmall,
  '&[data-ruled]:not([data-on])::before': { content: '""', position: 'absolute', inset: 'auto 9px -3px', height: 1, background: RULE },
  '&[data-on]': { background: PICKED },
  '& > .pick': { display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', gap: 3, padding: '6px 9px 8px' },
  '& > .sound': { top: 0, right: 0 },
  '& > .acts': { bottom: 0, right: 0 },
  '& .kept': { right: 'calc(var(--key) / 2 - 9px)', bottom: 'calc(max(38px,var(--key)) / 2 - 9px)' },
  '& .head': { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', alignContent: 'flex-end', gap: '2px 7px', minHeight: 26, paddingRight: 'calc(var(--key) - 9px)' },
  '& .head [data-tinted]': { marginBottom: 3 },
  '&[data-below] .head': { alignItems: 'flex-start', alignContent: 'flex-start', '& [data-tinted]': { marginTop: 2 } },
  '& .name': { minWidth: 0, maxWidth: '100%' },
  '&[data-on] .lemma': { textDecoration: 'underline 1.5px', textUnderlineOffset: 4 },
  '& .meaning': { overflowWrap: 'anywhere', lineHeight: 1.47 },
  // 意思和书里的写法各起一行；最后空出两个按钮的宽，写到右下角之前就换行，选中时按钮不压住字
  '& .gloss': { display: 'block', '& .form::before': { content: '"\\A"', whiteSpace: 'pre' }, '& > .meaning:empty + .form::before': { content: 'none' }, '&::after': { content: '""', display: 'inline-block', width: 'calc(var(--key) * 2 - 12px)', height: 1 } },
  '@container reader-panel (max-width: 400px)': { '& .lemma': { fontSize: size(18) }, '& .head': { columnGap: 5 } },
})

const drawLine = (above: boolean) => (p: CellParts) => (
  <Line {...p.root}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      <span className="name">
        {above && p.reading}
        {p.lemma}
        {!above && p.reading}
      </span>
      <span className="brief">
        <span className="meaning">{p.meaning}</span>
        <span className="fine">
          {p.tags}
          {p.forms}
          {p.notes}
        </span>
      </span>
      {p.kept}
    </Pressable>
    {p.acts}
    {p.sound}
  </Line>
)
/** ruled：下面画一条线。这一行有说明时画在说明的下面，最后一行不画 */
const drawCell = (ruled: boolean) => (p: CellParts) => (
  <Cell {...p.root} data-ruled={ruled ? '' : undefined}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      <span style={{ display: 'block', minHeight: '1.3em', paddingRight: 'var(--key)', overflowWrap: 'anywhere' }}>{p.reading}</span>
      <span className="head">
        <span className="name">{p.lemma}</span>
        {p.tags}
      </span>
      <span className="gloss">
        <span className="meaning">{p.meaning}</span>
        {p.forms}
      </span>
      {p.kept}
    </Pressable>
    {p.sound}
    {p.acts}
  </Cell>
)
/** 右边一栏的词表。换栏数时每一格还是同一个词，选中的不变 */
export function SideVocabulary({ book, ex, phrase, entries }: Omit<VocabularyProps, 'word'> & Pick<ReturnType<typeof useEntries>, 'entries'>) {
  const columns = useWordColumns((x) => x.columns)
  const above = book.lang.readingAbove
  const { t } = useTranslation('reader')
  if (columns === 1)
    return (
      <Lines data-columns={columns}>
        <Cells book={book} ex={ex} phrase={phrase} entries={entries} render={drawLine(above)} />
      </Lines>
    )
  return (
    <Duo data-columns={columns}>
      {entries.map((entry, i) => {
        if (i % 2) return null
        const pair = entries.slice(i, i + 2)
        const more = i + 2 < entries.length
        const notes = pair.flatMap(({ item, key }) => (item?.word && (item.word.dictionaryReading || item.word.note) ? [{ key, word: item.word }] : []))
        return (
          <Fragment key={entry.key}>
            <Cells book={book} ex={ex} phrase={phrase} entries={pair} render={drawCell(more && !notes.length)} />
            {notes.map(({ key, word }, n) => (
              <Usage key={key} data-ruled={more && n === notes.length - 1 ? '' : undefined}>
                <b>{word.lemma}</b> {word.dictionaryReading && t('dictionaryReading', { reading: word.dictionaryReading })} {word.note}
              </Usage>
            ))}
          </Fragment>
        )
      })}
    </Duo>
  )
}
const segment = `linear-gradient(${RULE} 0 0)`
/** 上面这一行的说明，占满两栏。线和格子下面的一样分成两截 */
const Usage = styled('li')({
  position: 'relative',
  gridColumn: '1 / -1',
  overflowWrap: 'anywhere',
  padding: '0 9px 9px',
  fontSize: size(13),
  lineHeight: 1.55,
  color: role('on-surface-variant'),
  '&[data-ruled]::before': { content: '""', position: 'absolute', inset: 'auto 9px -3px', height: 1, background: `${segment} left / calc(50% - 13.5px) 100% no-repeat, ${segment} right / calc(50% - 13.5px) 100% no-repeat` },
})
