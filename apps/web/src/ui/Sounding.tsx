import { styled } from '@mui/material/styles'

/** 每一条的高度、动起来时慢多少秒。停着的样子就是这几个高度，关掉动画也看得出是在出声 */
const BARS = [
  [5, 0.32],
  [11, 0.14],
  [18, 0],
  [12, 0.2],
  [6, 0.42],
] as const
const Root = styled('svg')({
  flex: 'none',
  fill: 'currentColor',
  '& > rect': { transformBox: 'fill-box', transformOrigin: 'center', animation: 'sounding .86s ease-in-out infinite alternate' },
  '@keyframes sounding': { '0%': { transform: 'scaleY(.35)' }, '55%': { transform: 'scaleY(1)' }, '100%': { transform: 'scaleY(.55)' } },
})
/** 正在出声：五条高低在动的短线。和喇叭图标占一样大的地方，换过来时旁边不动 */
export const Sounding = ({ size = 24 }: { size?: number }) => (
  <Root viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" data-sounding="">
    {BARS.map(([height, delay], i) => (
      <rect key={height} x={1.2 + i * 4.8} y={12 - height / 2} width={2.4} height={height} rx={1.2} style={{ animationDelay: `-${delay}s` }} />
    ))}
  </Root>
)
