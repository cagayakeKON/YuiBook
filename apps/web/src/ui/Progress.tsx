import { styled } from '@mui/material/styles'
import { role } from '../theme/index.ts'
import { Icon, type IconName } from './Icon.tsx'

const R = 14.5
const ROUND = 2 * Math.PI * R
export interface RingProps {
  percent: number | null
  idle?: boolean
  icon: IconName
  size?: number
  /** 出错了：换成红的，再加一个点，不只靠颜色 */
  bad?: boolean
}
/** 进度：一圈，中间放图标 */
export function Ring({ percent, icon, size = 32, bad, idle }: RingProps) {
  const busy = percent === null && !idle
  return (
    <RingRoot data-busy={busy ? '' : undefined} style={{ width: size, height: size }} data-bad={bad ? '' : undefined}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r={R} />
        <circle cx="16" cy="16" r={R} strokeDasharray={`${(ROUND * (percent ?? (busy ? 30 : 0))) / 100} ${ROUND}`} />
      </svg>
      <Icon name={icon} size={size * 0.52} />
    </RingRoot>
  )
}
const RingRoot = styled('span')({
  position: 'relative',
  display: 'grid',
  placeItems: 'center',
  flex: 'none',
  '& > svg:first-of-type': { position: 'absolute', inset: 0, transform: 'rotate(-90deg)', fill: 'none', strokeWidth: 3, strokeLinecap: 'round' },
  '& circle:first-of-type': { stroke: role('outline-variant') },
  '& circle:last-of-type': { stroke: role('primary'), transition: 'stroke-dasharray .3s' },
  '@media (prefers-reduced-motion: no-preference)': { '&[data-busy] > svg:first-of-type': { animation: 'progressSpin 1.2s linear infinite' } },
  '@keyframes progressSpin': { to: { transform: 'rotate(270deg)' } },
  '&[data-bad] circle:last-of-type': { stroke: role('error') },
  '&[data-bad]::after': { content: '""', position: 'absolute', top: -2, right: -2, width: 10, height: 10, borderRadius: 5, background: role('error'), boxShadow: `0 0 0 2px ${role('surface')}` },
})

/** 在等，不知道要多久：三分之一圈在转，从正上方开始。不写大小就贴着按钮的边 */
export const Spin = ({ size }: { size?: number }) => (
  <SpinRoot viewBox="0 0 32 32" aria-hidden="true" style={size ? { position: 'static', width: size, height: size } : undefined}>
    <circle cx="16" cy="16" r="13.5" strokeDasharray="28 100" transform="rotate(-90 16 16)" />
  </SpinRoot>
)
const SpinRoot = styled('svg')({
  '&&': { position: 'absolute', inset: 1, width: 'calc(100% - 2px)', height: 'calc(100% - 2px)' },
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.5,
  strokeLinecap: 'round',
  animation: 'spin 1s linear infinite',
  '@keyframes spin': { to: { transform: 'rotate(360deg)' } },
})

/** 进度：一条。停着的时候是灰的 */
export const Bar = ({ percent, idle }: { percent: number | null; idle?: boolean }) => (
  <BarRoot data-busy={percent === null ? '' : undefined} data-idle={idle ? '' : undefined} aria-hidden="true">
    <i style={{ width: `${Math.min(100, percent ?? 32)}%` }} />
  </BarRoot>
)
const BarRoot = styled('span')({
  display: 'block',
  height: 6,
  borderRadius: 3,
  background: role('outline-variant'),
  overflow: 'hidden',
  '& > i': { display: 'block', height: '100%', borderRadius: 3, background: role('primary'), transition: 'width .3s' },
  '&[data-busy] > i': { transition: 'none', animation: 'pendingBar 1.5s ease-in-out infinite alternate' },
  '@keyframes pendingBar': { to: { transform: 'translateX(212.5%)' } },
  '@media (prefers-reduced-motion: reduce)': { '&[data-busy] > i': { animation: 'none', width: '100% !important', opacity: 0.3 } },
  '&[data-idle] > i': { background: role('outline') },
})
