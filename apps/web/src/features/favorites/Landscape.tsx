import { styled } from '@mui/material/styles'
import { role } from '../../theme/index.ts'

const far = `color-mix(in srgb, ${role('hero')} 24%, var(--sky))`
const middle = `color-mix(in srgb, ${role('hero')} 46%, var(--sky))`
const near = `color-mix(in srgb, ${role('hero')} 82%, var(--sky))`
/** 只在“回到书里”的右边，上面和左边都慢慢变淡，不压到字 */
const Root = styled('svg')({
  position: 'absolute',
  zIndex: -1,
  right: 0,
  bottom: 0,
  width: '73%',
  height: 55,
  opacity: 0.78,
  pointerEvents: 'none',
  maskImage: 'linear-gradient(90deg,transparent,#000 70%),linear-gradient(0deg,#000 30%,transparent)',
  maskComposite: 'intersect',
  '& .sun': { fill: role('accent'), stroke: 'none' },
  '& .light': { fill: 'none', stroke: role('accent'), strokeWidth: 1.6, strokeLinecap: 'round' },
  '& .water': { fill: `color-mix(in srgb, ${role('accent')} 20%, var(--sky))` },
  '& .far': { fill: far },
  '& .middle': { fill: middle },
  '& .near': { fill: near },
  '& .birds': { fill: 'none', stroke: near, strokeWidth: 1.35, strokeLinecap: 'round' },
})
const TREES = [
  [365, 48, 0.71],
  [378, 48, 1],
  [389, 48, 1.53],
  [396, 48, 1.07],
  [347, 48, 0.45],
  [357, 48, 0.55],
] as const

/** 出处下面的一小片风景，用这本书的颜色画 */
export const Landscape = () => (
  <Root aria-hidden="true" viewBox="0 0 400 72" preserveAspectRatio="xMaxYMid slice">
    <circle className="sun" cx="282" cy="34" r="17" />
    <path className="far" d="M0 24q44 11 86 9t85 3q30-14 70 4t62 1q52-30 97-17v27H0Z" />
    <path className="middle" d="M0 38q64-14 115-5t72 11l52 7H0Zm400-20-28 7-33 12-27 5-16 7-27 1h131Z" />
    <path className="water" d="M0 50h400v22H0Z" />
    <path className="light" d="M259 52h41m-29 3h18m-11 3h22m-35 3h19m-8 4h12m-5 3h-5" />
    <path className="near" d="M400 26q-24 2-41 13t-41 13l40 2 42-2ZM0 35q60-3 128 9t80 12l-93 2 59 5 22 9H0zm400 20-58 3-28 8-29 6h115Z" />
    {TREES.map(([x, y, scale]) => (
      <path key={x} className="near" transform={`translate(${x} ${y}) scale(${scale})`} d="M0-27-6-13-3-14-8-6-5-7-10 0H9L4-7 7-6 3-14 6-13Z" />
    ))}
    <path className="birds" d="M219 14q5 0 7 4 2-5 6-6m-34 9q4 0 6 3 1-4 5-5m32 4q3 0 4 2 1-3 4-3" />
  </Root>
)
