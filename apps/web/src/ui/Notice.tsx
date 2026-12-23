import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { radius, role } from '../theme/index.ts'

interface NoticeProps {
  testId: string
  title: string
  children: ReactNode
  /** 右边的按钮 */
  action?: ReactNode
  bad?: boolean
}
/** 弹窗最上面的一块话：缺什么、为什么停下，还有怎么办 */
export function Notice({ testId, title, children, action, bad }: NoticeProps) {
  return (
    <Root role="alert" data-testid={testId} data-bad={bad ? '' : undefined}>
      <div>
        <b>{title}</b>
        <small>{children}</small>
      </div>
      {action}
    </Root>
  )
}
const Root = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '8px 12px',
  marginTop: 20,
  padding: '14px 12px 14px 18px',
  borderRadius: radius.field,
  background: role('primary-container'),
  color: role('on-primary-container'),
  // 按钮要从底色里跳出来
  '--tonal-bg': role('paper'),
  '--tonal-fg': role('primary'),
  '&[data-bad]': { background: `color-mix(in srgb, ${role('error')} 10%, ${role('surface-container-low')})`, color: role('on-surface'), '& b': { color: role('error') } },
  '& > div': { flex: '1 1 220px' },
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500 },
  '& small': { display: 'block', fontSize: 14, lineHeight: '22px', textWrap: 'pretty' },
})
