import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { Book } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import type { Listed } from './listed.ts'
import { cell, hovered, PICKED, RULE, size } from './look.ts'
import { aroundParticle } from './study.ts'
import { type CellParts, WordCell } from './words.tsx'

const Title = styled('h2')({ margin: 0, padding: '16px 0 9px', borderTop: `1px solid ${RULE}`, fontSize: size(13), lineHeight: 1.5, fontWeight: 550, letterSpacing: '.04em', color: role('on-surface-variant') })
const Grid = styled('ul')({ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '2px 6px', margin: '0 -7px', containerType: 'inline-size' })
/** 一行写完：前面的词和它、它的意思，按钮在最右边 */
const inline = {
  '& > .pick': { display: 'flex', alignItems: 'baseline', gap: 10, paddingRight: 'calc(var(--key) * 3 + 4px)' },
  '& .lemma': { flex: 'none', maxWidth: '60%', paddingRight: 0 },
} as const
const Cell = styled('li')(cell, hovered, {
  minHeight: 'max(38px,var(--key))',
  borderRadius: corner.chip,
  '&[data-on]': { background: PICKED },
  // 上面一行写它和它管的词，右边是三个按钮；意思在下面占满一行
  '& > .pick': { display: 'block', padding: '6px 7px 7px' },
  '& > .sound': { top: 0, right: 0 },
  '& > .acts': { top: 0, right: 'var(--key)' },
  '& .kept': { top: 'calc(max(38px,var(--key)) / 2 - 9px)', right: 'calc(var(--key) * 1.5 - 9px)' },
  '& .lemma': { minHeight: '1.65em', paddingRight: 'calc(var(--key) * 3 - 7px)', fontSize: size(16), lineHeight: 1.65, fontWeight: 550, color: role('on-surface') },
  '&[data-below] .lemma': { fontSize: size(16), lineHeight: 1.65, fontWeight: 500 },
  '&[data-on] .lemma': { color: role('primary') },
  '& .meaning': { display: 'block', fontSize: size(13), lineHeight: 1.45, color: role('on-surface-variant'), '& > small': { fontSize: 'inherit' } },
  '@container (min-width: 600px)': inline,
  // 半格里放了三个按钮，剩下的写不下“瓜実顔を”：一个占一整行。手指的按钮大，更早换过来
  '@container (max-width: 348px)': { gridColumn: '1 / -1', ...inline },
  '@media (pointer: coarse)': { '@container (max-width: 440px)': { gridColumn: '1 / -1', ...inline } },
})
const draw = (p: CellParts) => (
  <Cell {...p.root}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      {p.lemma}
      <span className="meaning">{p.meaning}</span>
      {p.kept}
    </Pressable>
    {p.sound}
    {p.acts}
  </Cell>
)
/** side 是在右边一栏里：上面还有“词语”这个标题，它低一级。手机上词语自己是一页，没有别的标题 */
interface ParticlesProps {
  book: Book
  ex: Explaining
  particles: Listed[]
  side: boolean
}
/** 助词在这一句里管什么：和它前面的词连着写，后面是它的作用。英语里是介词、冠词这些，连着后面的词 */
export function Particles({ book, ex, particles, side }: ParticlesProps) {
  const { t } = useTranslation('reader')
  if (!particles.length) return null
  return (
    <>
      <Title as={side ? 'h3' : 'h2'}>{t(book.lang.space ? 'study.functionWords' : 'study.particles')}</Title>
      <Grid>
        {particles.map((p) => (
          <WordCell key={p.word.at[0]} book={book} ex={ex} item={p} testId={ids.reader.particle} name={aroundParticle(ex.s, p.word, book.lang.space)} render={draw} />
        ))}
      </Grid>
    </>
  )
}
