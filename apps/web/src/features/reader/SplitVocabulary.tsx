import { styled } from '@mui/material/styles'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'
import { ACTIONS, CELL, type CellParts, cell, measuring, PhraseCell, picked, SMALL, SOUND, TARGET, useEntries, useShapes, type VocabularyProps, WordCell, widthOf } from './words.tsx'

const GAP = 12
const PAD = 10
const APART = 10
const RULE = `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`

/**
 * 上下分开时的词表：手指点，地方窄。书里的写法和读音写在同一行小字里，下面一行只留短标签，
 * 右下角让给两个按钮，所以手机上短的词也能两个一行。
 */
const Grid = styled('ul')({
  display: 'grid',
  gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
  columnGap: GAP,
  margin: `-6px -${PAD}px 0`,
  ...measuring,
})
const Cell = styled('li')(cell, {
  minHeight: CELL + 1,
  borderBottom: RULE,
  '&:not([data-shape=half])': { gridColumn: '1/-1' },
  '&[data-on]': { ...picked, borderBottomColor: 'transparent' },
  '& > .pick': {
    display: 'grid',
    gridTemplateColumns: 'minmax(var(--head,3em),max-content) minmax(0,1fr)',
    columnGap: APART,
    alignContent: 'end',
    padding: `9px ${PAD}px 10px`,
  },
  '& .reading': { gridColumn: '1/-1', justifySelf: 'start', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 8px', marginRight: SOUND, '& > .reading': { margin: 0 }, '& [data-id]': { lineHeight: '17px' } },
  '& .lemma': { fontSize: '1.36em', lineHeight: 1.36 },
  '& .meaning': { paddingTop: '.28em', lineHeight: 1.45, textWrap: 'pretty', overflowWrap: 'anywhere' },
  '& .line': { gridColumn: '1/-1', justifySelf: 'start', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', marginTop: 3, minHeight: 20, paddingRight: ACTIONS },
  // 读音在原形下面的：意思旁边有两行的高度
  '&[data-below]:not([data-shape=flow])': { '& .reading': { gridColumn: 1, gridRow: 2, marginRight: 0 }, '& .meaning': { gridRow: '1 / span 2', paddingRight: SOUND } },
  '&[data-shape=flow] > .pick': { gridTemplateColumns: 'minmax(0,1fr)', '& > .lemma': { whiteSpace: 'normal', overflowWrap: 'anywhere', textWrap: 'balance' }, '& > .reading': { whiteSpace: 'normal' }, '& > .meaning': { paddingTop: 2, paddingRight: 0, lineHeight: 1.6 } },
  '&[data-shape=flow][data-below] .lemma': { paddingRight: SOUND },
})
/** 这么宽，助词、意思和三个按钮就能写在一行里 */
const INLINE = '@media (min-width: 620px)'
/** 助词也是两个一行。手机上意思写在下面一行，上面一行右边留给三个按钮 */
const Small = styled('ul')({ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', columnGap: GAP, margin: `6px -${PAD}px 8px` })
const LINE = { display: 'grid', gridTemplateColumns: 'minmax(2.4em,max-content) minmax(0,1fr)', alignItems: 'baseline', alignContent: 'center', gap: 10, padding: `8px ${SMALL}px 8px ${PAD}px` }
const SmallCell = styled('li')(cell, {
  minHeight: TARGET,
  '&[data-on]': picked,
  '& > .pick': { display: 'block', padding: `10px ${PAD}px 8px` },
  '&:not([data-shape=half])': { gridColumn: '1/-1' },
  '&:not([data-shape=half]) > .pick': LINE,
  [INLINE]: { '& > .pick': LINE },
  // 和喇叭在同一行，意思在它们下面
  '& > .acts': { top: 0, bottom: 'auto', right: TARGET },
  '& .kept': { top: 11, right: TARGET + 11 },
  '& .lemma': { fontSize: '1.08em', lineHeight: '26px' },
  '& .meaning': { display: 'block', fontSize: '.92em', lineHeight: 1.45, color: role('on-surface-variant'), overflowWrap: 'anywhere', '& > small': { fontSize: 'inherit' } },
})

/** 小字的一行：读音，和书里写成的别的样子 */
const small = (p: CellParts) =>
  (p.reading || p.forms) && (
    <span className="reading">
      {p.reading}
      {p.forms}
    </span>
  )
const draw = (above: boolean) => (p: CellParts) => (
  <Cell {...p.root} data-below={above ? undefined : ''}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      {above && small(p)}
      {p.lemma}
      <span className="meaning">{p.meaning}</span>
      {!above && p.reading}
      <span className="line">
        {p.tags}
        {!above && p.forms}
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

/** 手机上助词那一行：它自己，和右边三个按钮。放不下的占满一行 */
const smallWidths = (c: Element) => ({ reading: 0, lemma: 0, meaning: 0, line: widthOf(c.querySelector('.lemma')) })
const SMALL_ROOM = { gap: GAP, pad: PAD * 2, apart: 0, above: true, actions: SMALL - PAD }

export function SplitVocabulary(props: VocabularyProps) {
  const { book, ex, phrase } = props
  const { entries, particles } = useEntries(props)
  const above = book.lang.readingAbove
  const { grid, shapes } = useShapes(entries, { gap: GAP, pad: PAD * 2, apart: APART, above })
  const minor = useShapes(particles, SMALL_ROOM, smallWidths)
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
        <Small ref={minor.grid}>
          {particles.map((p, i) => (
            <WordCell key={p.word.at[0]} book={book} ex={ex} shape={minor.shapes[i] ?? 'row'} item={p} testId={ids.reader.particle} render={drawSmall} />
          ))}
        </Small>
      )}
    </div>
  )
}
