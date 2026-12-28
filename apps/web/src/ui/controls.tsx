import InputBase, { type InputBaseProps } from '@mui/material/InputBase'
import ListSubheader from '@mui/material/ListSubheader'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'
import MuiSwitch from '@mui/material/Switch'
import { styled } from '@mui/material/styles'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { isNativeLang, language, type NativeCode, nativeLanguages } from '@yuibook/languages'
import { type InputHTMLAttributes, type ReactNode, type Ref, useId, useRef } from 'react'
import { partOf } from '../testids.ts'
import { bookFont, role } from '../theme/index.ts'
import { IconButton } from './buttons.tsx'
import { Icon, type IconName } from './Icon.tsx'
import { useSlide } from './useSlide.ts'

const Count = styled('small')({ fontSize: 13, fontVariantNumeric: 'tabular-nums', opacity: 0.8 })

interface SegmentedProps<V extends string | number> {
  testId: string
  label: string
  value: V
  options: { value: V; label: ReactNode; count?: number }[]
  onChange(value: V): void
  className?: string
}
/** 几个里选一个。每一段用 data-id 区分 */
export function Segmented<V extends string | number>({ testId, label, value, options, onChange, className }: SegmentedProps<V>) {
  const group = useRef<HTMLDivElement>(null)
  useSlide(group, value)
  return (
    <ToggleButtonGroup
      ref={group}
      sx={
        options.some((o) => o.count !== undefined)
          ? {
              '@media (max-width:420px)': { '&.MuiToggleButtonGroup-root': { scrollbarWidth: 'thin', '&::-webkit-scrollbar': { display: 'block', height: 3 }, '&::-webkit-scrollbar-thumb': { background: role('outline-variant'), borderRadius: '4px' } }, '& > .MuiToggleButton-root': { paddingInline: '8px' } },
            }
          : undefined
      }
      exclusive
      aria-label={label}
      value={value}
      className={className}
      onChange={(_, v: V | null) => v !== null && onChange(v)}
    >
      {options.map((o) => (
        <ToggleButton
          key={o.value}
          value={o.value}
          data-testid={testId}
          data-id={o.value}
          onFocus={(event) => {
            const group = event.currentTarget.parentElement
            if (group && group.scrollWidth > group.clientWidth) event.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })
          }}
        >
          {o.label}
          {o.count !== undefined && <Count sx={{ '@media (max-width:420px)': { display: o.value === value ? 'inline' : 'none' } }}>{o.count}</Count>}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

export function Switch({ testId, label, checked, onChange }: { testId: string; label: string; checked: boolean; onChange(on: boolean): void }) {
  return <MuiSwitch checked={checked} onChange={(_, on) => onChange(on)} slotProps={{ input: { 'aria-label': label, 'data-testid': testId } as React.InputHTMLAttributes<HTMLInputElement> }} />
}

export interface PickGroup {
  label?: string
  options: { value: string; label: string }[]
}
// Select 会给所有子项注入 option 和点击行为。分组标题只读，不参加选择或键盘移动。
const GroupTitle = Object.assign(({ children }: { children: ReactNode }) => <ListSubheader role="presentation">{children}</ListSubheader>, { muiSkipListHighlight: true })

/** 下拉选择。选项多，或者不常改的时候用 */
export function Pick({ testId, label, value, groups, onChange, className }: { testId: string; label: string; value: string; groups: PickGroup[]; onChange(value: string): void; className?: string }) {
  return (
    <Select value={value} className={className} onChange={(e) => onChange(e.target.value)} IconComponent={DropIcon} SelectDisplayProps={{ 'aria-label': label, 'data-testid': testId } as React.HTMLAttributes<HTMLDivElement>}>
      {groups.flatMap((g) => [
        ...(g.label ? [<GroupTitle key={`group-${g.label}`}>{g.label}</GroupTitle>] : []),
        ...g.options.map((o) => (
          <MenuItem key={o.value} value={o.value} data-testid={partOf.option(testId)} data-id={o.value}>
            {o.label}
          </MenuItem>
        )),
      ])}
    </Select>
  )
}
const nativeOptions = [{ options: nativeLanguages.map(({ code, label }) => ({ value: code, label })) }]
export function NativePick({ testId, label, value, onChange }: { testId: string; label: string; value: string; onChange(value: NativeCode): void }) {
  return (
    <Pick
      testId={testId}
      label={label}
      value={value}
      groups={nativeOptions}
      onChange={(code) => {
        if (isNativeLang(code)) onChange(code)
      }}
    />
  )
}
const DropIcon = ({ className }: { className?: string }) => <Icon name="chevronDown" className={className ?? ''} />

export interface TextInputProps extends Omit<InputBaseProps, 'onChange' | 'inputProps' | 'slotProps'> {
  testId: string
  /** 念给读屏软件听的名字 */
  label: string
  value: string
  onChange(value: string): void
  /** 直接交给输入框的：maxLength、lang、enterKeyHint 这些 */
  input?: InputHTMLAttributes<HTMLInputElement> & { 'data-id'?: string }
}
/** 没有外框和标题的输入框，样子由 look 决定 */
export function TextInput({ testId, label, onChange, input, ...rest }: TextInputProps) {
  return <InputBase autoComplete="off" onChange={(e) => onChange(e.target.value)} slotProps={{ input: { 'aria-label': label, 'data-testid': testId, ...input } as object }} {...rest} />
}

interface SearchFieldProps {
  startAdornment?: ReactNode
  onEscape?(): void
  testId: string
  label: string
  placeholder: string
  value: string
  onChange(value: string): void
  size?: 'small' | 'medium'
  clearLabel: string
  className?: string
  inputRef?: Ref<HTMLInputElement>
}
export function SearchField({ startAdornment, testId, label, placeholder, value, onChange, size = 'medium', clearLabel, className, inputRef, onEscape }: SearchFieldProps) {
  return (
    <TextInput
      testId={testId}
      label={label}
      look="search"
      onKeyDown={(e) => {
        if (onEscape && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          onEscape()
        }
      }}
      type="search"
      size={size}
      className={className ?? ''}
      value={value}
      placeholder={placeholder}
      {...(inputRef ? { inputRef } : {})}
      onChange={onChange}
      startAdornment={startAdornment ?? <Icon name="search" size={size === 'small' ? 20 : 22} />}
      endAdornment={value ? <IconButton testId={partOf.clear(testId)} icon="close" iconSize={20} label={clearLabel} onClick={() => onChange('')} /> : undefined}
    />
  )
}

const FieldRoot = styled('div')({ marginTop: 18, '&[data-bare]': { marginTop: 0 }, '& > label': { display: 'block', fontSize: 14, lineHeight: '20px', color: role('on-surface-variant'), marginBottom: 6 }, '&:focus-within > label': { color: role('primary') } })
export interface FieldProps extends Omit<InputBaseProps, 'onChange' | 'inputProps'> {
  testId: string
  label: string
  value: string
  onChange(value: string): void
  maxLength?: number
  lang?: string | undefined
  /** 填的是书里的字，用书的字体 */
  book?: boolean
  /** 名字只念给读屏软件听 */
  hideLabel?: boolean
  /** 多行的高度，比如 min(34vh,240px) */
  area?: string
}
/** 弹窗里的一栏：上面是名字，下面是输入框 */
export function Field({ testId, label, onChange, className, maxLength, lang, book, area, hideLabel, look = 'field', ...rest }: FieldProps) {
  const id = useId()
  const font = book && lang ? { fontFamily: bookFont(language(lang)), fontWeight: 500 } : {}
  return (
    <FieldRoot className={className} data-bare={hideLabel ? '' : undefined}>
      {!hideLabel && <label htmlFor={id}>{label}</label>}
      <InputBase
        id={id}
        fullWidth
        look={look}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        slotProps={{ input: { 'data-testid': testId, maxLength, lang, ...(hideLabel ? { 'aria-label': label } : {}), style: { ...font, ...(area ? { height: `calc(${area} - 22px)` } : {}) } } as object }}
        {...(area ? { inputComponent: 'textarea' } : {})}
        {...rest}
      />
    </FieldRoot>
  )
}

export function RowIcon({ name }: { name: IconName }) {
  return <Icon name={name} size={22} />
}
