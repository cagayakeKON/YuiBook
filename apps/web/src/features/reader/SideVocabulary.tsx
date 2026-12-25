import { styled } from '@mui/material/styles'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'
import { ACTIONS, CELL, type CellParts, cell, measuring, PhraseCell, picked, SMALL, SOUND, TARGET, useEntries, useShapes, type VocabularyProps, WordCell } from './words.tsx'

const GAP = 26
const PAD = 12
const APART = 16
const RULE = `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`

/** 宽栏的词表：两栏对齐，一格像词典的一条。原形、意思在一行，词性、重音、书里的写法和用法排在下面一行 */
const Grid = styled('ul')({
  display: 'grid',
  gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
  columnGap: GAP,
  margin: `0 -${PAD}px`,
  ...measuring,
})
const Cell = styled('li')(cell, {
  minHeight: CELL + 1,
  borderBottom: RULE,
  '&:not([data-shape=half])': { gridColumn: '1/-1' },
  '&[data-on]': { ...picked, borderBottomColor: 'transparent' },
  '@media (hover: hover)': { '&:not([data-on]):has(> .pick:hover)': { background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)` } },
  '& > .pick': {
    display: 'grid',
    gridTemplateColumns: 'minmax(var(--head,4em),max-content) minmax(0,1fr)',
    columnGap: APART,
    // 没有读音的那一格，原形和旁边的仍然在一条线上
    alignContent: 'end',
    padding: `10px ${PAD}px 11px`,
  },
  '& .reading': { gridColumn: '1/-1', justifySelf: 'start', marginRight: SOUND },
  '& .lemma': { fontSize: '1.42em', lineHeight: 1.36 },
  '& .meaning': { paddingTop: '.3em', lineHeight: 1.45, textWrap: 'pretty', overflowWrap: 'anywhere' },
  '& .line': { gridColumn: '1/-1', justifySelf: 'start', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 10px', marginTop: 3, minHeight: 22, paddingRight: ACTIONS },
  // 读音在原形下面的：意思旁边有两行的高度
  '&[data-below]:not([data-shape=flow])': { '& .reading': { gridColumn: 1, gridRow: 2, marginRight: 0 }, '& .meaning': { gridRow: '1 / span 2', paddingRight: SOUND } },
  '&[data-shape=flow] > .pick': { gridTemplateColumns: 'minmax(0,1fr)', '& > .lemma': { whiteSpace: 'normal', overflowWrap: 'anywhere', textWrap: 'balance' }, '& > .reading': { whiteSpace: 'normal' }, '& > .meaning': { paddingTop: 2, paddingRight: 0, lineHeight: 1.6 } },
  '&[data-shape=flow][data-below] .lemma': { paddingRight: SOUND },
})
const Small = styled('ul')({ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,284px),1fr))', columnGap: GAP, margin: `6px -${PAD}px 10px` })
const SmallCell = styled('li')(cell, {
  minHeight: TARGET,
  '&[data-on]': picked,
  '@media (hover: hover)': { '&:not([data-on]):has(> .pick:hover)': { background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)` } },
  '& > .pick': { display: 'flex', alignItems: 'baseline', alignContent: 'center', gap: 10, padding: `9px ${SMALL}px 9px ${PAD}px` },
  '& > .acts': { right: TARGET },
  '& .kept': { right: TARGET + 11 },
  '& .lemma': { fontSize: '1.08em' },
  '& .meaning': { fontSize: '.92em', lineHeight: 1.45, color: role('on-surface-variant'), overflowWrap: 'anywhere', '& > small': { fontSize: 'inherit' } },
})

const draw = (above: boolean) => (p: CellParts) => (
  <Cell {...p.root} data-below={above ? undefined : ''}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      {above && p.reading}
      {p.lemma}
      <span className="meaning">{p.meaning}</span>
      {!above && p.reading}
      <span className="line">
        {p.tags}
        {p.forms}
        {p.notes.map((x) => (
          <span key={x} className="note">
            {x}
          </span>
        ))}
      </span>
      {p.kept}
    </Pressable>
    {p.sound}
    {p.acts}
  </Cell>
)
const drawSmall = (p: CellParts) => (
  <SmallCell {...p.root}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      {p.lemma}
      <span className="meaning">{p.meaning}</span>
      {p.kept}
    </Pressable>
    {p.sound}
    {p.acts}
  </SmallCell>
)

/** 右边一栏的词表。短的两个一行，长的自己占一行；助词排在最后 */
export function SideVocabulary(props: VocabularyProps) {
  const { book, ex, phrase } = props
  const { entries, particles } = useEntries(props)
  const above = book.lang.readingAbove
  const { grid, shapes } = useShapes(entries, { gap: GAP, pad: PAD * 2, apart: APART, above })
  const render = draw(above)
  return (
    <div data-vocabulary="">
      {entries.length > 0 && (
        <Grid ref={grid}>
          {entries.map((e, i) => {
            const shared = { book, ex, shape: shapes[i] ?? 'row', render }
            return e.item ? <WordCell key={e.key} {...shared} item={e.item} /> : <PhraseCell key={e.key} {...shared} phrase={e.phrase} on={phrase === e.phrase.at[0]} />
          })}
        </Grid>
      )}
      {particles.length > 0 && (
        <Small>
          {particles.map((p) => (
            <WordCell key={p.word.at[0]} book={book} ex={ex} shape="row" item={p} testId={ids.reader.particle} render={drawSmall} />
          ))}
        </Small>
      )}
    </div>
  )
}
