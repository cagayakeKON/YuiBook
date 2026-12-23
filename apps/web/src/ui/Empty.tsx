import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import { heroSurface, radius, role } from '../theme/index.ts'

/** 整个画面还是空的时候：左边说清楚怎么开始，右边是一块能马上动手的深色块 */
export const EmptyLayout = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 28,
  paddingTop: 12,
  [theme.containerQueries('page').up(940)]: { gridTemplateColumns: 'minmax(260px,1fr) minmax(0,2.4fr)', gap: 48, padding: 0 },
}))
export const EmptyWords = styled('div')(({ theme }) => ({
  '& > h1': { ...theme.typography.h1, lineHeight: '40px' },
  '& > p': { fontSize: 17, lineHeight: '30px', color: role('on-surface-variant'), margin: '10px 0 24px', maxWidth: '26em', textWrap: 'pretty' },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8 },
  [theme.containerQueries('page').up(940)]: { paddingTop: 20, '& > h1': { fontSize: 32, lineHeight: '44px' } },
}))
export const emptyCard = (theme: Theme): CSSObject => ({
  ...heroSurface,
  borderRadius: radius.outer,
  padding: '24px 20px',
  minHeight: 340,
  display: 'flex',
  [theme.containerQueries('page').up(940)]: { padding: '44px 56px', minHeight: 'calc((100dvh - 56px)/var(--zoom,1))' },
})
