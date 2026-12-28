import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import MuiCheckbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import MuiRadio from '@mui/material/Radio'
import MuiRadioGroup from '@mui/material/RadioGroup'
import { type CSSObject, styled } from '@mui/material/styles'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import type { ReactNode } from 'react'
import { ellipsis, lineClamp, paperInk, radius, role, stateLayer } from '../theme/index.ts'
import { Icon } from './Icon.tsx'

/* ---------- 大方块：每个选项直接画成选了以后的样子 ---------- */
const TileGroup = styled(ToggleButtonGroup)({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: 0, borderRadius: 0, background: 'none', overflow: 'visible' })
const Tile = styled(ToggleButton)({
  '&&&': { height: 88, borderRadius: 18, flexDirection: 'column', gap: 4, padding: 0, backgroundColor: role('surface-container'), color: role('on-surface'), boxShadow: 'none' },
  '&&&.Mui-selected': { boxShadow: `inset 0 0 0 3px ${role('primary')}`, '&::before': { display: 'none' } },
  '&&&[data-look]:not(.Mui-selected)': { boxShadow: `inset 0 0 0 1px ${role('outline-variant')}` },
  '& > b': { fontSize: 28, lineHeight: '34px', fontWeight: 600 },
  '@media (max-height:480px)': { '&&&': { height: 72 } },
})
interface TilesProps<V extends string> {
  testId: string
  label: string
  value: V
  options: { value: V; label: ReactNode; sample: ReactNode; look?: keyof typeof paperInk }[]
  onChange(value: V): void
}
export function Tiles<V extends string>({ testId, label, value, options, onChange }: TilesProps<V>) {
  return (
    <TileGroup data-tiles="" exclusive value={value} aria-label={label} onChange={(_, v: V | null) => v !== null && onChange(v)}>
      {options.map((o) => (
        <Tile key={o.value} value={o.value} data-testid={testId} data-id={o.value} data-look={o.look} style={o.look ? paperInk[o.look] : undefined}>
          {o.look && value === o.value && (
            <span style={{ position: 'absolute', right: 10, top: 6 }}>
              <Icon name="check" size={18} />
            </span>
          )}
          {o.sample}
          {o.label}
        </Tile>
      ))}
    </TileGroup>
  )
}

/** 单选、多选的一行。前面的记号都占 24，字从同一条线开始；整行都能点，指着时整行变色 */
const choiceLine: CSSObject = {
  ...stateLayer,
  display: 'grid',
  gridTemplateColumns: '24px minmax(0,1fr)',
  gap: '0 12px',
  borderRadius: radius.field,
  cursor: 'pointer',
  '& > :first-child': { justifySelf: 'center' },
}
/* ---------- 单选：每一项有标题和一行说明 ---------- */
const RadioLine = styled('label')({
  ...choiceLine,
  padding: '14px 12px',
  minHeight: 52,
  alignItems: 'start',
  '&:has(:checked)': { backgroundColor: role('primary-container'), color: role('on-primary-container'), '& small': { color: 'inherit' } },
  '& small > b': { display: 'block', fontWeight: 400, ...ellipsis },
})
const RadioTitle = styled('b')({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', fontSize: 16, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' })
const RadioDetail = styled('small')({ display: 'block', fontSize: 14, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', fontVariantNumeric: 'tabular-nums' })
export function RadioGroup<V extends string>({ label, value, onChange, children }: { label: string; value: V; onChange(value: V): void; children: ReactNode }) {
  return (
    <MuiRadioGroup aria-label={label} value={value} onChange={(_, v) => onChange(v as V)}>
      {children}
    </MuiRadioGroup>
  )
}
interface RadioOptionProps {
  testId: string
  value: string
  title?: ReactNode
  /** 标题下面的一行说明 */
  detail?: ReactNode
  /** 样子不一样的自己写，就不用上面两个 */
  children?: ReactNode
  className?: string
}
export function RadioOption({ testId, value, title, detail, children, className }: RadioOptionProps) {
  return (
    <RadioLine data-testid={testId} data-id={value} className={className}>
      <MuiRadio value={value} />
      <span>
        {title && <RadioTitle>{title}</RadioTitle>}
        {detail && <RadioDetail>{detail}</RadioDetail>}
        {children}
      </span>
    </RadioLine>
  )
}

/* ---------- 多选：每一行前面打勾 ---------- */
const CheckLine = styled('label')({
  ...choiceLine,
  alignItems: 'center',
  padding: '8px 12px',
  minHeight: 56,
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500, ...lineClamp(2) },
  '& > svg': { color: role('primary') },
  '&&[data-off]': { cursor: 'default', '--state': '0%' },
  '&[data-off] b': { color: role('on-surface-variant') },
})
interface CheckRowProps {
  testId: string
  id: string
  title: ReactNode
  detail?: ReactNode
  checked: boolean
  disabled?: boolean
  /** 不能勾的时候，方框的位置放什么 */
  mark?: ReactNode
  onChange(on: boolean): void
}
export function CheckRow({ testId, id, title, detail, checked, disabled = false, mark, onChange }: CheckRowProps) {
  return (
    <CheckLine data-testid={testId} data-id={id} data-off={disabled ? '' : undefined} data-state={checked ? 'on' : disabled ? 'off' : 'free'}>
      {mark ?? <MuiCheckbox checked={checked} disabled={disabled} onChange={(_, on) => onChange(on)} />}
      <span>
        <b>{title}</b>
        {detail && <RadioDetail>{detail}</RadioDetail>}
      </span>
    </CheckLine>
  )
}

/** 名字旁边的一个小记号，比如“默认” */
export const Tag = styled('span')({ display: 'inline-block', padding: '0 8px', borderRadius: radius.small, fontSize: 12, lineHeight: '20px', fontWeight: 500, whiteSpace: 'nowrap', color: 'inherit', background: 'color-mix(in srgb, currentColor 12%, transparent)' })

/** 标签：点一下选上，再点一下去掉 */
export function ToggleChip({ testId, id, label, pressed, onClick }: { testId: string; id: string; label: string; pressed: boolean; onClick(): void }) {
  return <Chip component="button" type="button" label={label} data-testid={testId} data-id={id} aria-pressed={pressed} onClick={onClick} />
}

const FoldRoot = styled(Accordion)({ marginTop: 20 })
/** 平时收起来的一段 */
export function Fold({ testId, title, open, children }: { testId: string; title: ReactNode; open: boolean; children: ReactNode }) {
  return (
    <FoldRoot defaultExpanded={open}>
      <AccordionSummary data-testid={testId} expandIcon={<Icon name="chevronDown" size={20} />}>
        {title}
      </AccordionSummary>
      <AccordionDetails>{children}</AccordionDetails>
    </FoldRoot>
  )
}
