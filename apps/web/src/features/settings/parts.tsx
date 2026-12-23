import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { joinedRows, radius, role } from '../../theme/index.ts'

export const Lead = styled('p')({ fontSize: 15, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', marginBottom: 16 })
/** 几行连成一张卡 */
export const Card = styled('div')(joinedRows(radius.field, radius.joint))
export const Group = styled('h3')({ fontSize: 14, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant'), margin: '24px 4px 8px', '&:first-of-type': { marginTop: 0 } })

const Root = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px 16px',
  minHeight: 72,
  padding: '14px 12px 14px 18px',
  background: role('surface-container'),
  '& > p': { flex: '1 1 180px', fontSize: 16, lineHeight: '24px', fontWeight: 500, '& > small': { display: 'block', fontSize: 14, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant'), textWrap: 'pretty' } },
})
/** 左边是名字，右边是怎么选 */
export const Line = ({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) => (
  <Root>
    <p>
      {title}
      {hint && <small>{hint}</small>}
    </p>
    {children}
  </Root>
)
