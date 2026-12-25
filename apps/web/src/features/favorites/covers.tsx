import { styled } from '@mui/material/styles'
import { corner, role } from '../../theme/index.ts'
import { artStyle, type BookFace, faceStyle } from '../../ui/index.ts'

/** 很小的一张封面，只用来认出是哪本书 */
const Root = styled('i')({
  position: 'relative',
  flex: 'none',
  display: 'inline-block',
  width: 15,
  height: 21,
  borderRadius: corner.tick,
  overflow: 'hidden',
  background: `50% 30%/cover no-repeat ${role('hero')}`,
  boxShadow: 'inset 2px 0 #12072019',
  '&[data-plain]::before': { content: '""', position: 'absolute', right: 3, bottom: 4, width: 6, height: 6, borderRadius: '50%', background: role('accent') },
})
export const MiniCover = ({ face }: { face: BookFace }) => <Root aria-hidden data-plain={face.cover === 'title' ? '' : undefined} style={{ ...faceStyle(face), ...(face.cover === 'image' ? { backgroundImage: `url("${face.image}")` } : artStyle(face)) }} />

/** 几本书叠在一起，说明现在看的是所有来源 */
export const Stack = styled('span')({
  display: 'inline-flex',
  alignItems: 'center',
  flex: 'none',
  paddingLeft: 1,
  '& > i': { boxShadow: `0 0 0 1.5px ${role('surface')}` },
  '& > i + i': { marginLeft: -9 },
  '& > i:first-of-type:not(:only-child)': { transform: 'rotate(-12deg)' },
  '& > i:last-of-type:not(:only-child)': { transform: 'rotate(7deg)' },
})
