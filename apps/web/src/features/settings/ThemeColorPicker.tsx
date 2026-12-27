import { styled } from '@mui/material/styles'
import { type CSSProperties, type KeyboardEvent, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { setSettings, useCurrentBook, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, DEFAULT_SEED, hitArea, matchThemeSwatch, parseThemeColor, role, schemeOf, seedForThemeColor, stateLayer, THEME_COLOR_SWATCHES, typeSize, wellColor } from '../../theme/index.ts'
import { Icon, Pressable, setThemeColorPreview, useThemeColorPreview } from '../../ui/index.ts'
import { DesktopColors } from './DesktopColors.tsx'

const PickerRoot = styled('div')({
  width: '100%',
  display: 'grid',
  gap: 14,
  containerType: 'inline-size',
  '& [data-actions]': { display: 'contents' },
  '& [data-follow], & label': {
    justifyContent: 'flex-start',
    minHeight: 48,
    borderRadius: corner.control,
    padding: '8px 12px',
    fontSize: typeSize.bodySmall,
    gap: 10,
  },
  '& label': { order: 1 },
  '& small': { fontSize: typeSize.captionSmall, color: role('on-surface-variant'), marginLeft: 'auto', textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere' },
  '& [role=radiogroup]': { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px 5px', margin: 0, alignItems: 'start' },
  '& [role=radiogroup] [role=radio]': { width: '100%', height: 'auto', minHeight: 64, padding: '6px 0', borderRadius: corner.control, gap: 6 },
  '& [role=radio] > em': { fontSize: typeSize.captionSmall, lineHeight: '18px', overflowWrap: 'anywhere', fontStyle: 'normal', fontWeight: 500, textAlign: 'center', maxWidth: '100%' },
})

const TopActions = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8,
})

const pillBase = {
  position: 'relative',
  minHeight: 36,
  minWidth: 44,
  padding: '6px 12px',
  borderRadius: corner.pill,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  fontWeight: 500,
  background: wellColor,
  color: role('on-surface'),
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  ...stateLayer,
  ...hitArea(4, 0),
  '&[data-active]': {
    background: role('primary-container'),
    color: role('on-primary-container'),
    fontWeight: 600,
  },
} as const

const FollowButton = styled(Pressable)({
  '&&': {
    ...pillBase,
  },
  '&&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: 2,
  },
})

const CustomLabel = styled('label')({
  ...pillBase,
  paddingLeft: 9,
  cursor: 'pointer',
  userSelect: 'none',
  '&:has(:focus-visible)': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: 2,
  },
})

const CustomInput = styled('input')({
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  margin: 0,
  padding: 0,
  border: 0,
  opacity: 0,
  cursor: 'pointer',
})

const CustomDot = styled('span')({
  width: 20,
  height: 20,
  flex: 'none',
  borderRadius: '50%',
  display: 'grid',
  placeItems: 'center',
  background: 'conic-gradient(from 0deg, #d9534f, #e89f3c, #5cb85c, #3b9ea8, #4f6fd8, #9b59b6, #d9534f)',
  boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${role('on-surface')} 18%, transparent)`,
  '&[data-custom]': {
    background: 'var(--swatch)',
    color: 'var(--on-swatch)',
    boxShadow: `0 0 0 1.5px ${role('primary-container')}, 0 0 0 3px var(--swatch)`,
  },
})

const SwatchSlot = styled('div')({
  width: '100%',
  containerType: 'inline-size',
  '&[data-split]': {
    flex: '0 0 100%',
    order: 2,
    marginTop: 6,
  },
})

const SwatchGrid = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(44px, 1fr))',
  justifyItems: 'center',
  gap: 4,
  '@container (min-width: 394px)': {
    gridTemplateColumns: 'repeat(8, 44px)',
    justifyContent: 'start',
    gap: '4px 6px',
    marginLeft: -6,
  },
})

const SwatchButton = styled(Pressable)({
  '&&': {
    width: 44,
    height: 44,
    padding: 0,
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    backgroundImage: 'none',
  },
  '& > span': {
    width: 32,
    height: 32,
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    background: 'var(--swatch)',
    color: 'var(--on-swatch)',
    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${role('on-surface')} 14%, transparent)`,
    transition: 'transform .16s ease, box-shadow .16s ease',
  },
  '@media (hover: hover)': {
    '&&:hover > span': { transform: 'scale(1.08)' },
  },
  '&&[data-selected] > span': {
    boxShadow: `0 0 0 2px ${role('paper')}, 0 0 0 4px var(--swatch)`,
  },
  '&&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -2,
  },
})

export function useThemeColorLabel(color: string | null): string {
  const { t } = useTranslation('settings')
  const hex = parseThemeColor(color)
  if (!hex) return t('themeColor.followBook')
  const swatch = matchThemeSwatch(hex)
  return swatch ? t(`themeColor.swatches.${swatch.id}`) : t('themeColor.customValue', { color: hex.toUpperCase() })
}

export function useThemeColorDisplay(): { activeColor: string | null; isFollow: boolean } {
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const activeColor = parseThemeColor(previewColor ?? themeColor)
  return { activeColor, isFollow: activeColor === null }
}

/** 紧凑主题色选择：跟随当前书、八组命名色板与自定义取色，实时预览并立即保存 */
export function ThemeColorPicker({ split = false, desktop }: { split?: boolean; desktop?: (value: string | null) => void }) {
  const { t } = useTranslation('settings')
  const { activeColor, isFollow } = useThemeColorDisplay()
  const currentBook = useCurrentBook()
  const activeSwatch = matchThemeSwatch(activeColor)
  const isCustom = activeColor !== null && activeSwatch === null
  const selectedIndex = activeSwatch ? THEME_COLOR_SWATCHES.findIndex((s) => s.id === activeSwatch.id) : -1

  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([])
  const customInputRef = useRef<HTMLInputElement>(null)
  const selectPreset = (next: string | null) => {
    setThemeColorPreview(null)
    if (desktop) desktop(next)
    else setSettings({ themeColor: next })
  }
  // 只有原生取色器确认的 change 落盘，拖动只更新预览。收起和取消不写入。
  useEffect(() => {
    const input = customInputRef.current
    if (!input) return
    const commit = () => {
      const hex = parseThemeColor(input.value)
      setThemeColorPreview(null)
      if (hex) setSettings({ themeColor: hex })
    }
    const cancel = () => setThemeColorPreview(null)
    input.addEventListener('change', commit)
    input.addEventListener('cancel', cancel)
    return () => {
      input.removeEventListener('change', commit)
      input.removeEventListener('cancel', cancel)
      cancel()
    }
  }, [])

  const onSwatchKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const index = swatchRefs.current.indexOf(target as HTMLButtonElement)
    if (index < 0) return
    const count = THEME_COLOR_SWATCHES.length
    let next = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + count) % count
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    if (next < 0) return
    event.preventDefault()
    const picked = THEME_COLOR_SWATCHES[next]
    if (!picked) return
    selectPreset(picked.seed[0])
    swatchRefs.current[next]?.focus({ preventScroll: true })
  }

  const customInputValue = activeColor ?? parseThemeColor(currentBook?.record.look.seed[0]) ?? DEFAULT_SEED[0]
  const customScheme = isCustom ? schemeOf(seedForThemeColor(activeColor) ?? DEFAULT_SEED) : null
  const customDotStyle = customScheme
    ? ({
        '--swatch': `light-dark(${customScheme.primary[0]},${customScheme.primary[1]})`,
        '--on-swatch': `light-dark(${customScheme['on-primary'][0]},${customScheme['on-primary'][1]})`,
      } as CSSProperties)
    : undefined
  const customLabel = isCustom ? t('themeColor.customValue', { color: activeColor.toUpperCase() }) : t('themeColor.customColor')

  const actions = (
    <TopActions data-actions="">
      <FollowButton type="button" data-testid={ids.settings.themeColor} data-id="book" data-follow="" aria-pressed={isFollow} data-active={isFollow ? '' : undefined} onClick={() => selectPreset(null)}>
        {isFollow && <Icon name="check" size={16} />}
        <span>{t('themeColor.followBook')}</span>
        {!split && currentBook && <small>{currentBook.record.title}</small>}
      </FollowButton>
      <CustomLabel data-active={isCustom ? '' : undefined} title={customLabel}>
        <CustomInput
          ref={customInputRef}
          type="color"
          data-testid={ids.settings.themeColorCustom}
          data-state={isCustom ? 'selected' : 'idle'}
          aria-label={customLabel}
          value={customInputValue}
          onChange={(e) => {
            if (e.nativeEvent.type === 'input') setThemeColorPreview(parseThemeColor(e.currentTarget.value))
          }}
        />
        <CustomDot aria-hidden="true" data-custom={isCustom ? '' : undefined} style={customDotStyle}>
          {isCustom && <Icon name="check" size={13} />}
        </CustomDot>
        <span>{t('themeColor.custom')}</span>
        {!split && <small>{customInputValue.toUpperCase()}</small>}
      </CustomLabel>
    </TopActions>
  )

  const swatches = (
    <SwatchSlot data-split={split ? '' : undefined}>
      <SwatchGrid role="radiogroup" aria-label={t('themeColor.label')} onKeyDown={onSwatchKeyDown}>
        {THEME_COLOR_SWATCHES.map((swatch, index) => {
          const selected = activeSwatch?.id === swatch.id
          const name = t(`themeColor.swatches.${swatch.id}`)
          const scheme = schemeOf(swatch.seed)
          const tabIndex = selectedIndex >= 0 ? (selected ? 0 : -1) : index === 0 ? 0 : -1
          return (
            <SwatchButton
              key={swatch.id}
              ref={(el) => {
                swatchRefs.current[index] = el
              }}
              type="button"
              role="radio"
              tabIndex={tabIndex}
              data-testid={ids.settings.themeColor}
              data-id={swatch.id}
              aria-checked={selected}
              aria-label={name}
              title={name}
              data-selected={selected ? '' : undefined}
              style={
                {
                  '--swatch': `light-dark(${scheme.primary[0]},${scheme.primary[1]})`,
                  '--on-swatch': `light-dark(${scheme['on-primary'][0]},${scheme['on-primary'][1]})`,
                } as CSSProperties
              }
              onClick={() => selectPreset(swatch.seed[0])}
            >
              <span aria-hidden="true">{selected && <Icon name="check" size={18} />}</span>
              {!split && !desktop && <em>{name}</em>}
            </SwatchButton>
          )
        })}
      </SwatchGrid>
    </SwatchSlot>
  )

  if (desktop)
    return (
      <DesktopColors select={selectPreset} initialColor={customInputValue}>
        {swatches}
      </DesktopColors>
    )
  if (split)
    return (
      <>
        {actions}
        {swatches}
      </>
    )

  return (
    <PickerRoot>
      {actions}
      {swatches}
    </PickerRoot>
  )
}
