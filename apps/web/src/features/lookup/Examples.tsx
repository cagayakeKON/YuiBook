import { styled } from '@mui/material/styles'
import type { LookupResult } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { joinPunctuation } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Pressable, Ruby, Section, SectionHead } from '../../ui/index.ts'
import { noticeWide, useExamples } from './examples.ts'
import { PartGlosses } from './PartGlosses.tsx'
import { lookup } from './store.ts'

const Grid = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 12,
  [theme.containerQueries('page').up(620)]: { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', gridTemplateAreas: '"w p" "s s" "i i"', gap: 16 },
  [theme.containerQueries('page').up(1000)]: {
    gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr) minmax(0,1.15fr)',
    gridTemplateAreas: '"w p i" "s s i"',
    '--gloss-text': 'clamp(26px,2.4cqi,44px)',
  },
}))
const Card = styled(Pressable, { shouldForwardProp: (p) => p !== 'kind' })<{ kind: LookupResult['kind'] }>(({ theme }) => ({
  background: role('paper'),
  borderRadius: corner.surface,
  padding: 24,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  gap: 20,
  minHeight: 180,
  '& > p': { fontSize: typeSize.body, lineHeight: '26px', color: role('on-surface-variant') },
  [theme.containerQueries('page').up(620)]: { padding: '28px 32px', minHeight: 220 },
  variants: [
    {
      props: { kind: 'word' },
      style: {
        gridArea: 'w',
        background: role('primary-container'),
        color: role('on-primary-container'),
        '& > p': { color: 'inherit' },
        '& > b': { fontSize: typeSize.example, lineHeight: 1.35, fontWeight: 600 },
        '--ruby-size': '.24em',
        '--ruby-gap': '.1em',
        '--ruby-color': 'currentColor',
        [theme.containerQueries('page').up(1500)]: { '& > b': { fontSize: typeSize.exampleWide } },
      },
    },
    { props: { kind: 'phrase' }, style: { gridArea: 'p' } },
    { props: { kind: 'sentence' }, style: { gridArea: 's' } },
    {
      props: { kind: 'image' },
      style: {
        gridArea: 'i',
        minHeight: 320,
        padding: 0,
        [theme.containerQueries('page').up(620)]: { minHeight: 420, padding: 0 },
        '& > svg': { position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' },
        '& > p': { position: 'absolute', inset: 'auto 12px 12px', background: role('paper'), color: role('on-surface'), borderRadius: corner.control, padding: '10px 16px', fontSize: typeSize.bodySmall, lineHeight: '24px', '& > b': { fontWeight: 600, fontSize: typeSize.bodyLarge, marginRight: 12 } },
      },
    },
  ],
  // 窄的时候一张一行，不用指定位置
  [theme.containerQueries('page').down(620)]: { '&&': { gridArea: 'auto' } },
}))
const Still = styled('div')({ pointerEvents: 'none', borderRadius: radius.small })
/** 图片的例子：告示一直完整地在正中间，四周多出来的地方用墙补满，卡片是横是竖都行 */
const Notice = () => (
  <svg viewBox="70 -16 454 500" aria-hidden="true">
    <image href={noticeWide} x="-403" y="-316" width="1400" height="1100" />
  </svg>
)

function Example({ r }: { r: LookupResult }) {
  const line = r.lines[1]
  return (
    <Card kind={r.kind} data-testid={ids.lookup.example} data-id={r.kind} onClick={() => lookup.open({ type: 'free', result: r })}>
      {r.kind === 'image' ? (
        <>
          <Notice />
          <p>
            {line && (
              <BookText as="b" lang={r.lang}>
                {line.text}
              </BookText>
            )}
            {line?.meaning}
          </p>
        </>
      ) : (
        <>
          {r.kind === 'word' ? (
            <BookText as="b" lang={r.lang}>
              <Ruby text={r.query} reading={r.reading} lang={r.lang} />
            </BookText>
          ) : (
            <Still>
              <PartGlosses lang={r.lang} parts={joinPunctuation(r.parts)} />
            </Still>
          )}
          <p>{r.meaning}</p>
        </>
      )}
    </Card>
  )
}
/** 四个例子各用自己的样子，看一眼就知道会得到什么 */
export function Examples({ first, native }: { first: boolean; native: string }) {
  const { t } = useTranslation('lookup')
  const list = useExamples(native)
  if (!list.length) return null
  return (
    <Section>
      <SectionHead>
        <h2>{first ? t('examples.first') : t('examples.more')}</h2>
      </SectionHead>
      <Grid>
        {list.map((r) => (
          <Example key={r.query} r={r} />
        ))}
      </Grid>
    </Section>
  )
}
