import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { heroSurface, radius, role } from '../theme/index.ts'
import { Icon, type IconName } from './Icon.tsx'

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

/** 打不开、找不到时：还是读书的样子，左边是封面，右边是字，只是封面是空白的 */
export function BlankBook({ testId, icon, title, action, children }: { testId: string; icon: IconName; title: string; action: ReactNode; children: ReactNode }) {
  return (
    <Blank data-testid={testId}>
      <div className="cover">
        <Icon name={icon} />
      </div>
      <div className="words" role="alert">
        <h1>{title}</h1>
        <p>{children}</p>
        {action}
      </div>
    </Blank>
  )
}
const Blank = styled('main')(({ theme }) => ({
  height: '100%',
  display: 'grid',
  gridTemplateRows: 'minmax(0,2fr) minmax(0,3fr)',
  padding: 8,
  overflow: 'hidden auto',
  background: role('surface'),
  '& > .cover': { ...heroSurface, display: 'grid', placeItems: 'center', borderRadius: radius.outer, '& > svg': { width: 88, height: 88, padding: 26, borderRadius: 44, background: role('hero-2') } },
  '& > .words': { padding: '28px 16px', '& > h1': theme.typography.h1, '& > p': { fontSize: 17, lineHeight: '30px', color: role('on-surface-variant'), margin: '10px 0 24px', maxWidth: '26em', textWrap: 'pretty' } },
  [`${theme.breakpoints.up('md')}, (orientation: landscape) and (min-width:600px)`]: {
    gridTemplateColumns: '1fr 1fr',
    gridTemplateRows: 'minmax(0,1fr)',
    padding: 12,
    '& > .words': { alignSelf: 'center', padding: '0 clamp(32px,7vw,160px)', '& > h1': { fontSize: 32, lineHeight: '44px' } },
  },
}))
