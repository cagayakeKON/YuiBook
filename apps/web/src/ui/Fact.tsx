import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { radius, role } from '../theme/index.ts'
import { Icon, type IconName } from './Icon.tsx'

/** 开始做一件事以前，把几件要知道的事写明：左边图标，右边标题和说明 */
export const Facts = styled('ul')({ marginTop: 20, borderRadius: radius.field, background: role('surface-container') })
export function Fact({ icon, title, children }: { icon: IconName; title: ReactNode; children: ReactNode }) {
  return (
    <Root>
      <Icon name={icon} />
      <div>
        <b>{title}</b>
        <small>{children}</small>
      </div>
    </Root>
  )
}
const Root = styled('li')({
  display: 'grid',
  gridTemplateColumns: '24px minmax(0,1fr)',
  gap: 16,
  alignItems: 'start',
  padding: '14px 18px',
  '& + &': { borderTop: `1px solid ${role('outline-variant')}` },
  '& > svg': { color: role('on-surface-variant') },
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500 },
  '& small': { display: 'block', fontSize: 14, lineHeight: '22px', color: role('on-surface-variant'), textWrap: 'pretty', fontVariantNumeric: 'tabular-nums' },
})
