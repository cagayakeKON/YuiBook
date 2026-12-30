import type { Components, Theme } from '@mui/material/styles'
import { hideScrollbar, hitArea, raised, stateFade, stateLayer, wellColor } from '../mixins.ts'
import { role } from '../roles.ts'
import { motion, radius } from '../tokens.ts'

/**
 * 深色块（hero）里的按钮要换颜色。深色块自己写好这几个变量，
 * 里面的按钮就跟着变，不用每处再写一遍。见 heroSurface。
 */
const tonalBg = `var(--tonal-bg, ${role('secondary-container')})`
const tonalFg = `var(--tonal-fg, ${role('on-secondary-container')})`
const iconFg = `var(--icon-fg, ${role('on-surface-variant')})`
/** 现在按不了：字用旁边正文的颜色变淡。有底色的，底也换成同一种颜色的一层灰，不然深字压在深底上看不清 */
const disabled = { opacity: 0.45, color: 'inherit' } as const
const disabledFill = { '&.Mui-disabled': { backgroundColor: 'color-mix(in srgb, currentColor 24%, transparent)' } }

export const buttons: Components<Theme> = {
  MuiButtonBase: {
    defaultProps: { disableRipple: true },
    styleOverrides: { root: { ...stateLayer, fontFamily: 'inherit', '&.Mui-focusVisible': { outline: `2px solid ${role('primary')}` } } },
  },
  MuiButton: {
    defaultProps: { disableElevation: true, variant: 'text' },
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.button,
        position: 'relative',
        height: 40,
        minWidth: 0,
        padding: '0 20px',
        gap: 8,
        flex: 'none',
        borderRadius: radius.outer,
        whiteSpace: 'nowrap',
        transition: `border-radius .2s ${motion.ease}, ${stateFade}`,
        ...hitArea(4),
        '&:active': { ...((stateLayer['&:active'] as object) ?? {}), borderRadius: 14 },
        '&.Mui-disabled': disabled,
        // 没有底色的按钮：字（有图标时是图标）和上下的文字对齐，边距留在外面，只有按下去时才看得到
        '&[data-edge=start]': { marginLeft: -12, '&:has(> .MuiButton-startIcon)': { marginLeft: -8 } },
        '&[data-edge=end]': { marginRight: -12, '&:has(> .MuiButton-endIcon)': { marginRight: -8 } },
        variants: [
          { props: { size: 'large' }, style: { height: 52, borderRadius: 26, padding: '0 24px', fontSize: 16, lineHeight: '24px', fontVariantNumeric: 'tabular-nums' } },
          {
            props: { variant: 'accent' },
            // 按下去的状态（已收藏）换成另一种颜色
            style: {
              backgroundColor: role('accent'),
              color: role('on-accent'),
              '&[aria-pressed=true]': { backgroundColor: `var(--saved-bg, ${role('primary')})`, color: `var(--saved-fg, ${role('on-primary')})` },
              ...disabledFill,
            },
          },
          { props: { variant: 'filled' }, style: { backgroundColor: role('primary'), color: role('on-primary'), ...disabledFill } },
          { props: { variant: 'tonal' }, style: { backgroundColor: tonalBg, color: tonalFg, ...disabledFill } },
          { props: { variant: 'text' }, style: { color: `var(--text-fg, ${role('primary')})`, padding: '0 12px', backgroundColor: 'transparent' } },
          // 红字：会删东西。红底：删了找不回来，只用在最后确认的那个按钮上
          { props: { variant: 'text', color: 'error' }, style: { color: role('error') } },
          { props: { variant: 'filled', color: 'error' }, style: { backgroundColor: role('error'), color: role('on-error') } },
        ],
      }),
      startIcon: { margin: '0 0 0 -4px', '& > svg': { width: 22, height: 22 } },
      endIcon: { margin: '0 -4px 0 -4px', '& > svg': { width: 18, height: 18 } },
    },
  },
  MuiIconButton: {
    styleOverrides: {
      root: {
        position: 'relative',
        width: 40,
        height: 40,
        padding: 0,
        flex: 'none',
        borderRadius: 26,
        color: iconFg,
        ...hitArea(4),
        '&:hover': { ...((stateLayer['@media (hover: hover)'] as { '&:hover': object })['&:hover'] ?? {}), backgroundColor: 'transparent' },
        '&[aria-pressed=true]': { color: `var(--pressed-fg, ${role('primary')})` },
        '&.Mui-disabled': disabled,
        variants: [
          { props: { size: 'medium' }, style: { width: 44, height: 44 } },
          { props: { size: 'large' }, style: { width: 52, height: 52 } },
          { props: { tone: 'accent' }, style: { '&, &:hover': { backgroundColor: role('accent') }, color: role('on-accent'), ...disabledFill } },
          { props: { tone: 'tonal' }, style: { '&, &:hover': { backgroundColor: tonalBg }, color: tonalFg, '& > svg': { width: 20, height: 20 }, ...disabledFill } },
        ],
      },
    },
  },
  // 分段选择：一条底，选中的一段浮起来
  MuiToggleButtonGroup: {
    styleOverrides: {
      root: { gap: 2, padding: 4, borderRadius: 22, isolation: 'isolate', background: wellColor, maxWidth: '100%', overflow: 'auto hidden', ...hideScrollbar, '& .MuiToggleButtonGroup-grouped': { borderRadius: 18, border: 0, margin: 0 } },
    },
  },
  MuiToggleButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.button,
        height: 36,
        padding: '0 14px',
        gap: 6,
        flex: '1 0 auto',
        border: 0,
        whiteSpace: 'nowrap',
        color: role('on-surface-variant'),
        transition: `background-color .2s, color .2s, ${stateFade}`,
        ...hitArea(4, 0),
        // 中文以外的字长，收紧一点才放得下
        '&:not(:lang(zh))': { padding: '0 8px' },
        '&:hover': { backgroundColor: 'transparent' },
        '&.Mui-selected, &.Mui-selected:hover': {
          backgroundColor: 'transparent',
          color: role('on-surface'),
          '&::before': raised,
        },
      }),
    },
  },
  MuiChip: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...theme.typography.button,
        position: 'relative',
        height: 36,
        borderRadius: 18,
        color: role('on-surface-variant'),
        backgroundColor: role('surface-container-high'),
        transition: `background-color .2s, color .2s, ${stateFade}`,
        ...hitArea(4),
        '&[aria-pressed=true]': { backgroundColor: role('primary'), color: role('on-primary') },
        '&.MuiChip-clickable:hover': { backgroundColor: role('surface-container-high') },
        '&.MuiChip-clickable[aria-pressed=true]:hover': { backgroundColor: role('primary') },
      }),
      label: { padding: '0 16px' },
    },
  },
  MuiSwitch: {
    styleOverrides: {
      root: { width: 52, height: 44, padding: '6px 0', flex: 'none', overflow: 'visible' },
      switchBase: {
        padding: 0,
        top: 14,
        left: 8,
        color: role('outline'),
        backgroundImage: 'none',
        transition: `transform .25s ${motion.ease}`,
        '&:hover': { backgroundColor: 'transparent' },
        '&.Mui-checked': {
          color: role('on-primary'),
          transform: 'translateX(16px)',
          '&:hover': { backgroundColor: 'transparent' },
          '& .MuiSwitch-thumb': { width: 24, height: 24, margin: -4 },
          '& + .MuiSwitch-track': { opacity: 1, backgroundColor: role('primary'), boxShadow: 'none' },
          '& .MuiSwitch-input': { left: -24 },
        },
      },
      // 看不见的输入框正好盖住 52 × 44 的开关，跟着滑块平移时退回来。伸到外面的话，外层会被聚焦带着横着滚
      input: { left: -8, width: 52, height: 44, top: -14 },
      thumb: { width: 16, height: 16, boxShadow: 'none', transition: `width .25s ${motion.ease}, height .25s ${motion.ease}, margin .25s ${motion.ease}` },
      track: { height: 32, borderRadius: 16, opacity: 1, backgroundColor: role('surface-container-highest'), boxShadow: `inset 0 0 0 2px ${role('outline')}`, transition: 'background-color .2s, box-shadow .2s' },
    },
  },
  MuiCheckbox: {
    styleOverrides: {
      root: {
        padding: 0,
        marginLeft: -1,
        backgroundImage: 'none',
        color: role('on-surface-variant'),
        '& svg': { width: 26, height: 26 },
        width: 24,
        height: 24,
        '&.Mui-checked': { color: role('primary') },
        '&.Mui-disabled': { color: role('on-surface-variant'), opacity: 0.5 },
        '&:hover': { backgroundColor: 'transparent' },
      },
    },
  },
  MuiRadio: {
    styleOverrides: {
      root: {
        padding: 0,
        marginLeft: -1,
        backgroundImage: 'none',
        color: role('on-surface-variant'),
        '& svg': { width: 26, height: 26 },
        width: 24,
        height: 24,
        '&.Mui-checked': { color: role('primary') },
        '&.Mui-disabled': { color: role('on-surface-variant'), opacity: 0.5 },
        '&:hover': { backgroundColor: 'transparent' },
      },
    },
  },
}
