import MuiButton, { type ButtonProps as MuiButtonProps } from '@mui/material/Button'
import MuiIconButton, { type IconButtonProps as MuiIconButtonProps } from '@mui/material/IconButton'
import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon.tsx'
import { Ring, type RingProps, Spin } from './Progress.tsx'

/** 每个能点的东西都必须有 testId，自动化测试只靠它找 */
export interface ButtonProps extends Omit<MuiButtonProps, 'startIcon' | 'endIcon' | 'disableRipple'> {
  testId: string
  icon?: IconName
  iconEnd?: IconName
  /** 开关式的按钮：现在是不是按下的 */
  pressed?: boolean
  /** 点了以后还在等 */
  busy?: boolean
  /** 单独一行、没有底色的按钮：字和这一边的文字对齐 */
  edge?: 'start' | 'end'
  children: ReactNode
}
export function Button({ testId, icon, iconEnd, pressed, busy, edge, ...rest }: ButtonProps) {
  return <MuiButton data-testid={testId} data-edge={edge} aria-pressed={pressed} aria-busy={busy} startIcon={busy ? <Spin size={22} /> : icon && <Icon name={icon} filled={icon === 'bookmark' ? !!pressed : icon === 'play' || icon === 'pause'} />} endIcon={iconEnd && <Icon name={iconEnd} />} {...rest} />
}

/** 打开别的网站。不告诉对方是从哪里来的 */
export function LinkButton({ testId, href, children }: { testId: string; href: string; children: ReactNode }) {
  return (
    <MuiButton data-testid={testId} data-edge="start" size="small" sx={{ height: 'auto', minHeight: 40, py: 1, whiteSpace: 'normal', textAlign: 'left' }} {...({ component: 'a', href, target: '_blank', rel: 'noopener noreferrer' } as object)}>
      {children}
    </MuiButton>
  )
}

export interface IconButtonProps extends Omit<MuiIconButtonProps, 'children' | 'aria-label'> {
  testId: string
  icon?: IconName
  /** 不用图标，用一个字 */
  glyph?: ReactNode
  /** 不用图标，用一圈进度 */
  ring?: Omit<RingProps, 'size'>
  /** 念给读屏软件听 */
  label: string
  /** 指着时的提示，不写就用 label。快捷键写在这里 */
  hint?: string
  pressed?: boolean
  /** 点了以后还在等：图标外面转一圈 */
  busy?: boolean
  iconSize?: number
}
export function IconButton({ testId, icon, glyph, ring, label, hint = label, pressed, busy, iconSize, size = 'small', ...rest }: IconButtonProps) {
  return (
    <MuiIconButton data-testid={testId} aria-label={label} title={hint} aria-pressed={pressed} aria-busy={busy} size={size} {...rest}>
      {busy && <Spin />}
      {glyph}
      {ring && <Ring size={32} {...ring} />}
      {icon && <Icon name={icon} {...(icon === 'bookmark' || icon === 'ribbon' ? { filled: !!pressed } : {})} {...(iconSize ? { size: iconSize } : {})} />}
    </MuiIconButton>
  )
}
