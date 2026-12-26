import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { joinedRows, radius, role, typeSize } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'

export const Lead = styled('p')({ fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', marginBottom: 16 })
/** 前面还有别的东西的一组，隔开一点 */
export const Block = styled('section')({ marginTop: 24 })
/** 几行连成一张卡 */
export const Card = styled('div')(joinedRows(radius.field, radius.joint))
export const Group = styled('h3')({ fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant'), margin: '24px 0 8px', '&:first-of-type': { marginTop: 0 } })

const Root = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  alignContent: 'center',
  gap: '4px 16px',
  minHeight: 64,
  padding: '12px 12px 12px 18px',
  background: role('paper'),
  // 宽的时候名字和说明挨着，怎么选在右边、上下居中。窄的时候说明另起一行，用整行的宽度
  '& > .text': { display: 'contents', '@container pane (min-width:480px)': { display: 'block', flex: '1 1 200px', minWidth: 0 } },
  // 名字太长时在标点那里换行，不从一个词中间断开
  '& > .text > p': { flex: '1 1 120px', minWidth: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  '& > .text > small': { display: 'block', order: 1, flex: '0 0 100%', paddingRight: 6, overflowWrap: 'anywhere', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty' },
  // 按钮比名字高，说明往上收一点，看得出是在说这个名字
  '@container pane (max-width:479.95px)': { '& > .text:not(:last-child) > small': { marginTop: -4 } },
})
interface LineProps {
  title: ReactNode
  hint?: ReactNode
  children?: ReactNode
  'data-testid'?: string
  'data-id'?: string
}
/** 左边是名字和说明，右边是怎么选 */
export const Line = ({ title, hint, children, ...rest }: LineProps) => (
  <Root {...rest}>
    <div className="text">
      <p>{title}</p>
      {hint && <small>{hint}</small>}
    </div>
    {children}
  </Root>
)

const Tap = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 64,
  padding: '14px 16px 14px 18px',
  borderRadius: 0,
  background: role('paper'),
  fontSize: typeSize.body,
  lineHeight: '24px',
  fontWeight: 500,
  '&[data-bad]': { color: role('error') },
  '& > span:first-of-type': { flex: 1, minWidth: 0 },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant'), overflowWrap: 'anywhere' },
})
/** 点了去别处的一行 */
export const TapLine = ({ testId, title, hint, bad, onClick, returnTo }: { testId: string; title: string; hint?: string; bad?: boolean; onClick(): void; returnTo?: string }) => (
  <Tap data-testid={testId} data-return={returnTo} data-bad={bad ? '' : undefined} onClick={onClick}>
    <span>
      {title}
      {hint && <small>{hint}</small>}
    </span>
    {!bad && <Icon name="chevronRight" size={20} />}
  </Tap>
)
