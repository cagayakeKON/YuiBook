import { styled } from '@mui/material/styles'
import { radius, role } from '../../theme/index.ts'

/** 书架最上面的一排：摊开的书，旁边立着书脊。空的书架也是这几块，只是书是空白的 */
export const Top = styled('section')(({ theme }) => ({
  display: 'grid',
  gap: 12,
  '--book-height': 'clamp(400px,60vh,640px)',
  [theme.containerQueries('page').up(620)]: { gap: 24 },
  [theme.containerQueries('page').up(940)]: { gridTemplateColumns: 'minmax(0,1fr) auto' },
  '@media (max-height:560px) and (min-width:600px)': { '--book-height': 'calc(100vh - 48px)' },
}))
/** 摊开的书：左边是封面，右边是一页纸 */
export const Spread = styled('div')(({ theme }) => ({
  display: 'grid',
  borderRadius: radius.outer,
  position: 'relative',
  animation: 'enter .36s cubic-bezier(.2,0,0,1) both',
  ':root[data-swap] &': { animation: 'none' },
  [theme.containerQueries('page').up(620)]: { gridTemplateColumns: 'minmax(0,5fr) minmax(0,6fr)', gridTemplateRows: 'minmax(0,1fr)', height: 'var(--book-height)' },
}))
export const RightPage = styled('div')(({ theme }) => ({
  minHeight: 0,
  background: role('paper'),
  borderRadius: `0 0 ${radius.outer}px ${radius.outer}px`,
  padding: '18px 20px 20px',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  ':root[data-swap] &': { viewTransitionName: 'book-page' },
  '& > [data-strip]': { margin: '14px 0 18px' },
  [theme.containerQueries('page').up(620)]: {
    borderRadius: `0 ${radius.outer}px ${radius.outer}px 0`,
    padding: '28px 36px 32px',
    '& > [data-strip]': { margin: '22px 0 24px' },
    '&::before': {
      content: '""',
      position: 'absolute',
      inset: '0 auto 0 0',
      width: 32,
      pointerEvents: 'none',
      background: 'linear-gradient(90deg,light-dark(#0000001a,#0006),light-dark(#00000008,#0002) 45%,transparent)',
    },
  },
  [theme.containerQueries('page').up(1500)]: { padding: '36px 56px 40px' },
  '@media (max-height:560px) and (min-width:600px)': { padding: '16px 24px 18px', '& > [data-strip]': { margin: '10px 0 12px' } },
}))
/** 纸的最下面一排按钮 */
export const Actions = styled('div')(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  '& > :first-of-type': { flex: 1 },
  '& > :last-of-type': { minWidth: 112 },
  [theme.containerQueries('page').up(620)]: { '& > :first-of-type': { flex: 'none', minWidth: 136 } },
}))
