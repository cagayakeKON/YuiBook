import Drawer from '@mui/material/Drawer'
import Skeleton from '@mui/material/Skeleton'
import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react'
import { hideScrollbar, PHONE_TABS_SPACE, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP } from '../theme/index.ts'
import { useBackLayer } from './useBackLayer.ts'
import { usePopupColors } from './usePageColors.ts'

/** 会滚动的一整块。里面的排版按它自己的宽度变，不看屏幕宽度，所以同样的内容在画面和侧边面板里都能用 */
const frame = (theme: Theme): CSSObject => ({
  ...(theme.typography.body1 as CSSObject),
  position: 'relative',
  height: '100%',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  scrollbarColor: `${role('outline-variant')} transparent`,
  container: 'page / inline-size',
  background: 'var(--ground)',
  color: role('on-surface'),
})
const Root = styled('main')(({ theme }) => ({
  ...frame(theme),
  '--ground': role('surface'),
  '--gutter': '16px',
  '--section': '48px',
  [theme.breakpoints.up('sm')]: { '--gutter': '24px' },
  [theme.breakpoints.up('lg')]: { '--gutter': '32px', '--section': '64px' },
}))
/** --bar-space 由外壳给：下面有播放条时多留一点空 */
const Inner = styled('div')(({ theme }) => ({
  minHeight: '100%',
  padding: `${SAFE_TOP} calc(var(--gutter) + ${SAFE_RIGHT}) calc(24px + ${PHONE_TABS_SPACE} + var(--bar-space, 0px)) calc(var(--gutter) + ${SAFE_LEFT})`,
  [theme.breakpoints.up('sm')]: { padding: `calc(24px + ${SAFE_TOP}) calc(var(--gutter) + ${SAFE_RIGHT}) calc(64px + var(--bar-space, 0px)) calc(var(--gutter) + ${SAFE_LEFT})` },
  [theme.breakpoints.up('lg')]: { padding: `calc(28px + ${SAFE_TOP}) calc(40px + ${SAFE_RIGHT}) calc(72px + var(--bar-space, 0px)) 8px` },
}))
interface PageProps extends HTMLAttributes<HTMLElement> {
  testId: string
  state?: 'loading' | 'ready' | 'empty' | 'error'
  scrollRef?: Ref<HTMLElement>
}
/** 一个画面 */
export function Page({ testId, state = 'ready', children, scrollRef, ...rest }: PageProps) {
  return (
    <Root data-testid={testId} data-state={state} {...rest} ref={scrollRef ?? null}>
      <Inner className="page-inner">{children}</Inner>
    </Root>
  )
}

const PanelRoot = styled('section')(({ theme }) => ({ ...frame(theme), '--ground': role('surface-container-low'), '--field-ground': role('surface-container-high'), '--gutter': '20px', '--section': '36px', borderRadius: 'inherit' }))
/** 侧边的一块：收藏的详情、阅读时的查询 */
export function Panel({ testId, label, children, className, style, scrollRef }: { testId: string; label: string; children: ReactNode; className?: string; style?: CSSProperties | undefined; scrollRef?: Ref<HTMLElement> }) {
  return (
    <PanelRoot data-testid={testId} aria-label={label} className={className} style={style} ref={scrollRef ?? null}>
      {children}
    </PanelRoot>
  )
}

/** 从右边滑出来的一块，手机上从下面升起来 */
export function SidePanel({ open, onClose, ...panel }: { open: boolean; onClose(): void } & Parameters<typeof Panel>[0]) {
  useBackLayer(open, onClose)
  return (
    <Drawer style={usePopupColors()} anchor="right" open={open} onClose={onClose} slotProps={{ paper: { 'aria-label': panel.label } }}>
      <Panel {...panel} />
    </Drawer>
  )
}

const Bones = styled('div')({ display: 'grid', gap: 14 })
/** 还没出来的几行字。widths 是每一行的长度（百分比） */
export function SkeletonLines({ widths, className }: { widths: number[]; className?: string }) {
  return (
    <Bones aria-hidden="true" className={className}>
      {widths.map((w) => (
        <Skeleton key={w} variant="rounded" width={`${w}%`} height={14} />
      ))}
    </Bones>
  )
}

/** 夹在字里的一小条：这里的字还没出来。宽度用字的大小来算 */
export const Bone = ({ width }: { width: number }) => <Skeleton component="span" variant="rounded" width={`${width}em`} height=".9em" sx={{ display: 'inline-block', verticalAlign: '-.1em', maxWidth: '100%' }} />

/** 字还没出来，先按大约多少个全角字占好位置，出来以后下面的东西不跳 */
export const Reserved = ({ letters, children, ...rest }: { letters: number; children: ReactNode; 'data-testid'?: string }) => (
  <ReservedRoot data-room={'\u5b57'.repeat(letters)}>
    <span {...rest}>{children}</span>
  </ReservedRoot>
)
const ReservedRoot = styled('span')({ display: 'grid', '&::before': { content: 'attr(data-room)', visibility: 'hidden' }, '&::before, & > span': { gridArea: '1/1', overflowWrap: 'anywhere' } })

export const Section = styled('section')({ marginTop: 'var(--section)' })
/** 一段的标题行，右边放筛选和按钮 */
export const SectionHead = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: '8px 20px',
  minHeight: 44,
  marginBottom: 20,
  flexWrap: 'wrap',
  '& > h2': { ...theme.typography.h2, marginRight: 'auto' },
}))
/** 列表最下面的一句说明 */
export const FootNote = styled('p')({ width: '100%', color: role('on-surface-variant'), fontSize: 14, lineHeight: '22px', '& > button:not([data-edge])': { marginInline: 4 } })
/** 什么也没找到时 */
export const Nothing = styled('div')({ padding: '40px 4px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 18, fontSize: 18, lineHeight: '28px', overflowWrap: 'anywhere' })
export const RowScroll = styled('div')({ overflow: 'auto hidden', ...hideScrollbar })
