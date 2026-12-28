import MuiDialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Fade from '@mui/material/Fade'
import { styled } from '@mui/material/styles'
import type { TransitionProps } from '@mui/material/transitions'
import { cloneElement, type FormEvent, forwardRef, type ReactElement, type ReactNode, useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { partOf } from '../testids.ts'
import { motion, role, SAFE_TOP, typeSize } from '../theme/index.ts'
import { IconButton } from './buttons.tsx'
import { useIsLeaving } from './Leaving.tsx'
import { withdrawAside } from './Toast.tsx'
import { useBackLayer } from './useBackLayer.ts'
import { usePopupColors } from './usePageColors.ts'

// 费用说明等弹窗的正文可能没有按钮，溢出时也要能用键盘把说明读完。
function scrollableNotice(node: HTMLDivElement | null) {
  if (!node) return
  const update = () => {
    const scrolls = node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1
    if (scrolls) node.tabIndex = 0
    else node.removeAttribute('tabindex')
  }
  const observer = new ResizeObserver(update)
  observer.observe(node)
  for (const child of node.children) observer.observe(child)
  update()
  return () => observer.disconnect()
}

const Form = styled('form')(({ theme }) => ({
  display: 'contents',
  // 旁边有封面时：封面占左上角，其余的在右边排下来；窄的时候只有标题和它并排
  '&[data-aside]': {
    display: 'grid',
    flex: 'none',
    gridTemplateColumns: 'var(--aside) minmax(0,1fr)',
    // 封面比旁边的字高时，多出来的空放在标题那几行的下面，不把它们撑开
    gridTemplateRows: 'auto 1fr auto',
    alignItems: 'start',
    columnGap: 18,
    padding: '28px 28px 0',
    '--aside': '72px',
    '& > *, & > .MuiDialogContent-root > *': { gridColumn: '1/-1' },
    '& > .aside': { gridArea: '1/1/3/2' },
    '& > .MuiDialogTitle-root': { padding: 0, gridColumn: 2 },
    '& > .MuiDialogContent-root': { display: 'contents', '& > :not(* + *)': { gridColumn: 2 } },
    '& > .MuiDialogActions-root': {
      position: 'sticky',
      bottom: 0,
      zIndex: 2,
      marginTop: 14,
      padding: '6px 0 24px',
      background: role('surface-container-low'),
      '&::before': { content: '""', position: 'absolute', inset: 'auto 0 100%', height: 14, pointerEvents: 'none', background: `linear-gradient(transparent,${role('surface-container-low')})` },
    },
    [theme.breakpoints.up(800)]: {
      '--aside': '208px',
      gridTemplateRows: 'auto auto auto',
      columnGap: 36,
      padding: '32px 32px 0',
      '& > *, & > .MuiDialogContent-root > *': { gridColumn: 2 },
      '& > .aside': { gridArea: '1/1/9/2', paddingBottom: 20 },
      '& > .MuiDialogActions-root': { paddingBottom: 32 },
    },
  },
}))
/** 宽的时候并排放的两栏，左边宽一点。reverse 时右边宽。只有一栏时占满 */
export const FieldRow = styled('div', { shouldForwardProp: (p) => p !== 'reverse' })<{ reverse?: boolean }>(({ theme }) => ({
  display: 'grid',
  gap: '0 16px',
  '& > :only-child': { gridColumn: '1/-1' },
  [theme.breakpoints.up('sm')]: { gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' },
  variants: [{ props: { reverse: true }, style: { [theme.breakpoints.up('sm')]: { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.5fr)' } } }],
}))
/** 左边名字、右边选一个的一行。上下几行和输入框一样，左右两边都对齐 */
export const ChoiceRow = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px 16px',
  minHeight: 44,
  '& > :first-child': { flex: '1 0 110px', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  '& > :nth-child(2):last-child:not(.MuiInputBase-root)': { fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant') },
  '& > .MuiInputBase-root': { marginRight: -8 },
})
/** 右上角的叉和标题在同一条中线上。占满手机屏幕的弹窗，标题高一点，叉也跟着上去 */
const Close = styled(IconButton)(({ theme }) => ({ position: 'absolute', top: 22, right: 18, '&[data-full]': { [theme.breakpoints.down('sm')]: { top: `calc(4px + ${SAFE_TOP})`, right: 8 } } }))
const Space = styled('span')({ flex: 1 })
/** 没有按钮的弹窗，下面留一点空 */
const Foot = styled('div')({ flex: 'none', height: 12 })
/** 和标题之间的空由正文那一块留。旁边有封面时正文那一块不占位置，才自己留 */
const Hint = styled('p')({ fontSize: 15, lineHeight: '24px', color: role('on-surface-variant'), '[data-aside] &': { marginTop: 8 }, '& + [role="radiogroup"]': { marginTop: 16 } })

type DialogProps = Common & (Ends | Closes)
/** 有东西要确定的：取消和主要按钮在底边 */
interface Ends {
  actions: ReactNode
  closeId?: undefined
}
/** 只是看看、点了就生效的：右上角一个叉，没有主要按钮 */
interface Closes {
  actions?: undefined
  closeId: string
}
interface Common {
  testId: string
  open: boolean
  /** 从浮层里发起的确认，要能盖住浮层和它的遮罩。 */
  abovePopup?: boolean
  title: string
  description?: ReactNode
  onClose(): void
  /** 有它就是表单，回车或点主要按钮时提交 */
  onSubmit?(): void
  size?: 'small' | 'medium' | 'form' | 'card' | 'wide'
  /** 左边的次要操作 */
  extra?: ReactNode
  /** 左上角的一块，放封面 */
  aside?: ReactNode
  children: ReactNode
}
/**
 * 弹窗的退场。进场写在主题里（settle）。关上时先告诉里面的纸（data-closing）往下沉一点，
 * 整块到最后才淡掉，后面的字不会和弹窗的字叠在一起
 */
export const Settle = forwardRef(function Settle({ children, ...props }: TransitionProps & { children: ReactElement<{ 'data-closing'?: string | undefined }> }, ref: React.Ref<unknown>) {
  return (
    <Fade ref={ref} easing={{ exit: motion.leave }} {...props}>
      {cloneElement(children, { 'data-closing': props.in ? undefined : '' })}
    </Fade>
  )
})

export function Dialog({ testId, open, abovePopup, title, description, onClose, onSubmit, size = 'medium', extra, aside, actions, closeId, children }: DialogProps) {
  const id = useId()
  const { t } = useTranslation()
  useBackLayer(open, onClose)
  useEffect(() => {
    if (open) withdrawAside()
  }, [open])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // 弹窗画在别处，但事件会沿着组件往上走，不能让外面的表单也提交
    e.stopPropagation()
    onSubmit?.()
  }
  return (
    <MuiDialog style={usePopupColors()} open={open} onClose={onClose} size={size} aria-labelledby={id} data-testid={testId} sx={abovePopup ? (theme) => ({ zIndex: theme.zIndex.snackbar + 2 }) : undefined} slots={{ transition: Settle }}>
      <Form noValidate autoComplete="off" data-aside={aside ? '' : undefined} onSubmit={submit}>
        {aside && <div className="aside">{aside}</div>}
        <DialogTitle id={id} sx={closeId ? { paddingRight: '76px' } : {}}>
          {title}
        </DialogTitle>
        <DialogContent
          data-testid={partOf.content(testId)}
          ref={scrollableNotice}
          role="region"
          aria-labelledby={id}
          onFocusCapture={
            size === 'form' || size === 'card'
              ? (e) => {
                  const el = e.target as HTMLElement | null
                  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
                    requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest' }))
                  }
                }
              : undefined
          }
        >
          {description && <Hint>{description}</Hint>}
          {children}
        </DialogContent>
        {actions || extra ? (
          <DialogActions>
            {actions && extra}
            <Space />
            {actions ?? extra}
          </DialogActions>
        ) : (
          <Foot />
        )}
        {closeId && <Close testId={closeId} icon="close" size="medium" label={t('action.close')} data-full={size === 'form' ? '' : undefined} onClick={onClose} />}
      </Form>
    </MuiDialog>
  )
}

/** 占满整个画面的一层，从右边进来。外面包一层 Leaving，关上时就退回右边 */
export function FullPageDialog({ testId, label, children, onClose }: { testId: string; label: string; children: ReactNode; onClose(): void }) {
  const open = !useIsLeaving()
  useBackLayer(open, onClose)
  return (
    <MuiDialog style={usePopupColors()} open={open} fullScreen onClose={onClose} slots={{ transition: Settle }} slotProps={{ paper: { 'aria-label': label, sx: { margin: 0, width: '100%', maxWidth: 'none', height: '100%', maxHeight: 'none', borderRadius: 0 } } }} data-testid={testId}>
      {children}
    </MuiDialog>
  )
}
