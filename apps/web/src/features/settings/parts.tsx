import { type CSSObject, styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { corner, joinedRows, radius, role, typeSize } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'

// 只作用于底栏的独立设置页。桌面和阅读时打开的快捷弹窗仍用原来的成组卡片。
export const onPhone = '[data-settings-detail] &'
export const rule = `1px solid color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`
export const phoneHeading: CSSObject = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  fontWeight: 600,
  letterSpacing: '.015em',
  color: role('primary'),
  '&::after': { content: '""', flex: 1, height: 1, background: `color-mix(in srgb, ${role('outline-variant')} 54%, transparent)` },
}
export const StatusMark = styled('i')({
  display: 'grid',
  placeItems: 'center',
  flex: 'none',
  width: 46,
  height: 46,
  borderRadius: corner.pill,
  background: `color-mix(in srgb, ${role('primary-container')} 70%, ${role('paper')})`,
  color: role('on-primary-container'),
  '&[data-bad]': { color: role('error'), background: `color-mix(in srgb, ${role('error')} 10%, ${role('paper')})` },
})
export const PhoneGroup = styled('h3')({ ...phoneHeading, margin: '24px 0 5px' })

export const Lead = styled('p')({ fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', marginBottom: 16 })
/** 前面还有别的东西的一组，隔开一点 */
export const Block = styled('section')({ marginTop: 24 })
/** 几行连成一张卡 */
export const Card = styled('div')({
  ...joinedRows(radius.field, radius.joint),
  [onPhone]: {
    gap: 0,
    gridTemplateColumns: 'minmax(0,1fr)',
    '& > *': { borderRadius: 0, paddingInline: 0, background: 'transparent' },
    '& > * + *': { borderTop: rule },
  },
})
export const Group = styled('h3')({ fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant'), margin: '24px 0 8px', '&:first-of-type': { marginTop: 0 }, [onPhone]: { ...phoneHeading, marginBottom: 4 } })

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
  [onPhone]: {
    minHeight: 54,
    paddingBlock: 12,
    '& > svg:first-child': { color: `color-mix(in srgb, ${role('on-surface')} 54%, ${role('primary')})` },
    '& > svg:last-child': { color: role('outline') },
    '& small': { marginTop: 2, textWrap: 'pretty' },
  },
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
export const TapLine = ({ testId, title, hint, bad, icon, returnTo, onClick }: { testId: string; title: string; hint?: string; bad?: boolean; icon?: ReactNode; returnTo?: string; onClick(): void }) => (
  <Tap data-testid={testId} data-return={returnTo} data-bad={bad ? '' : undefined} onClick={onClick}>
    {icon}
    <span>
      {title}
      {hint && <small>{hint}</small>}
    </span>
    {!bad && <Icon name="chevronRight" size={20} />}
  </Tap>
)
