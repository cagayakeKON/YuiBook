import ButtonBase from '@mui/material/ButtonBase'
import { styled } from '@mui/material/styles'
import { ellipsis, radius, role } from '../theme/index.ts'

/** 一整块都能点的东西：封面、句子、列表的一行 */
export const Pressable = styled(ButtonBase)<{ 'data-testid': string }>({ display: 'block', textAlign: 'left', borderRadius: radius.row, justifyContent: 'normal', alignItems: 'normal' })

/** 像词典的索引：一行一条，用线隔开。look 决定一行里怎么排 */
export const IndexList = styled('ul')({
  '& > li': { display: 'flex', alignItems: 'center' },
  '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` },
  // 找到的字
  '& mark': { color: role('primary'), background: role('primary-container'), borderRadius: 4, boxShadow: `0 0 0 2px ${role('primary-container')}` },
})
export const IndexRow = styled(Pressable, { shouldForwardProp: (p) => p !== 'look' })<{ look: 'word' | 'found' | 'history' | 'related' }>(({ theme }) => ({
  flex: 1,
  display: 'grid',
  alignItems: 'center',
  gap: '0 12px',
  margin: '0 -12px',
  padding: '0 12px',
  minHeight: 56,
  fontSize: 16,
  '& > b': { fontSize: 20, lineHeight: '28px', fontWeight: 600, ...ellipsis },
  '& > small': { fontSize: 14, color: role('on-surface-variant'), ...ellipsis },
  '& > span': { fontSize: 15, lineHeight: '22px', ...ellipsis },
  variants: [
    {
      props: { look: 'word' },
      style: {
        gridTemplateColumns: '104px 108px minmax(0,1fr) 28px',
        [theme.containerQueries('page').down(620)]: {
          gridTemplateColumns: 'auto minmax(0,1fr) 28px',
          paddingBlock: 8,
          minHeight: 68,
          '& > b': { maxWidth: '42vw' },
          '& > small': { gridRow: 1, gridColumn: 2 },
          '& > span': { gridRow: 2, gridColumn: '1/3', fontSize: 14, color: role('on-surface-variant') },
          '& > i': { gridRow: '1/3', gridColumn: 3 },
        },
        [theme.containerQueries('page').between(860, 1040)]: { gridTemplateColumns: 'auto minmax(0,1fr) 28px', '& > small': { display: 'none' } },
      },
    },
    {
      props: { look: 'found' },
      style: {
        gridTemplateColumns: '32px minmax(0,1fr) auto',
        gap: '0 16px',
        minHeight: 72,
        paddingBlock: 10,
        '& > i': { gridRow: '1/3', gridColumn: 1 },
        '& > b': { fontSize: 18, gridColumn: 2, gridRow: 1 },
        '& > span': { gridColumn: 2, gridRow: 2, fontSize: 14, color: role('on-surface-variant') },
        '& > small': { gridColumn: 3, gridRow: '1/3', fontVariantNumeric: 'tabular-nums' },
      },
    },
    {
      props: { look: 'history' },
      style: {
        gridTemplateColumns: 'minmax(0,14em) minmax(0,1fr)',
        marginRight: 0,
        [theme.containerQueries('page').down(620)]: {
          gridTemplateColumns: 'minmax(0,1fr)',
          paddingBlock: 8,
          minHeight: 68,
          '& > span': { fontSize: 14, color: role('on-surface-variant') },
        },
      },
    },
    {
      props: { look: 'related' },
      style: {
        gridTemplateColumns: 'auto minmax(0,1fr)',
        minHeight: 64,
        paddingBlock: 8,
        alignContent: 'center',
        '& > b': { fontSize: 19 },
        '& > small': { alignSelf: 'end', paddingBottom: 3 },
        '& > span': { gridColumn: '1/-1', gridRow: 2, color: role('on-surface-variant'), whiteSpace: 'normal' },
      },
    },
  ],
}))
