import { styled } from '@mui/material/styles'
import { useSettings } from '../../data/index.ts'
import { radius, role, seedForThemeColor, WHITE_THEME } from '../../theme/index.ts'
import { useThemeColorPreview } from '../../ui/index.ts'

/** 纯白纸面上的主按钮用靛蓝，亮蓝留给深色块。 */
export function usePaperAction() {
  const color = useSettings((s) => s.themeColor)
  const preview = useThemeColorPreview((s) => s.color)
  return seedForThemeColor(preview ?? color) === WHITE_THEME ? 'filled' : 'accent'
}

/** 书架最上面的一排：摊开的书，旁边立着书脊。空的书架也是这几块，只是书是空白的 */
export const Top = styled('section')(({ theme }) => ({
  display: 'grid',
  gap: 12,
  gridTemplateColumns: 'minmax(0,1fr)',
  '--book-height': 'clamp(400px,60dvh,640px)',
  '&[data-shelf-changing] + * .MuiInputBase-root': { transition: 'none' },
  'html[data-opening] & [data-previous-face]': { display: 'none' },
  [theme.containerQueries('page').up(620)]: { gap: 24 },
  [theme.containerQueries('page').up(940)]: { gridTemplateColumns: 'minmax(0,1fr) auto' },
  '@media (max-height:560px) and (min-width:600px)': { '--book-height': 'calc(100dvh - 48px)' },
}))
/** 摊开的书：左边是封面，右边是一页纸 */
export const Spread = styled('div')(({ theme }) => ({
  display: 'grid',
  borderRadius: radius.outer,
  position: 'relative',
  animation: 'enter .36s cubic-bezier(.2,0,0,1) both',
  '[data-shelf-swapped] &': { animation: 'none' },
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

  '@media (max-height:660px) and (max-width:599px)': { padding: '10px 14px 12px' },
  [theme.containerQueries('page').up(620)]: {
    borderRadius: `0 ${radius.outer}px ${radius.outer}px 0`,
    padding: '28px 36px 32px',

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
  '@media (max-height:560px) and (min-width:600px)': { padding: '16px 24px 18px' },
}))
/** 空书架上的导入和恢复动作 */
export const Actions = styled('div')(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  '& > button': { flex: '1 1 auto', minWidth: 0, paddingInline: 12 },
  [theme.containerQueries('page').up(620)]: { '& > button': { maxWidth: 280 } },
}))
