import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { corner, role, typeSize } from '../theme/index.ts'

const Root = styled('span')({
  flex: 'none',
  padding: '0 7px',
  borderRadius: corner.book,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  fontWeight: 500,
  whiteSpace: 'nowrap',
  color: `var(--tag-fg, ${role('on-surface-variant')})`,
  background: `var(--tag-bg, color-mix(in srgb, ${role('on-surface')} 7%, transparent))`,
  '&[data-tinted]': { color: `var(--tag-fg, var(--word, ${role('on-surface')}))`, background: `var(--tag-bg, color-mix(in srgb, var(--word, ${role('on-surface')}) 12%, transparent))` },
})
/** 词典里的说法：词性、重音。角比较方，和用户自己加的圆头标签分得开。tinted 按词性着色 */
export function Term({ id, tinted, children }: { id: string; tinted?: boolean; children: ReactNode }) {
  return (
    <Root data-id={id} data-tinted={tinted ? '' : undefined}>
      {children}
    </Root>
  )
}
export const TermRow = styled('span')({ display: 'inline-flex', flexWrap: 'wrap', gap: 4 })
