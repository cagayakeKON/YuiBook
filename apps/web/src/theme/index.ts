import { createTheme } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { buttons } from './components/buttons.ts'
import { fields } from './components/fields.ts'
import { surfaces } from './components/surfaces.ts'
import { globalStyles } from './global.ts'
import { type Role, role } from './roles.ts'
import { fonts } from './tokens.ts'

/** MUI 要的一组颜色，全部指向这本书的颜色变量，换书时跟着变 */
const paint = (main: Role, contrast: Role) => ({ main: role(main), light: role(main), dark: role(main), contrastText: role(contrast) })
const text = (fontSize: number, lineHeight: number, fontWeight = 400, extra: CSSProperties = {}) => ({
  fontFamily: fonts.ui,
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
  letterSpacing: 0,
  ...extra,
})

export const theme = createTheme({
  cssVariables: { nativeColor: true, disableCssColorScheme: true },
  breakpoints: { values: { xs: 0, sm: 600, md: 960, lg: 1240, xl: 2200 } },
  palette: {
    primary: paint('primary', 'on-primary'),
    secondary: paint('secondary', 'on-primary'),
    error: paint('error', 'on-error'),
    background: { default: role('surface'), paper: role('paper') },
    text: { primary: role('on-surface'), secondary: role('on-surface-variant') },
    divider: role('outline-variant'),
  },
  shape: { borderRadius: 1 },
  spacing: 4,
  typography: {
    fontFamily: fonts.ui,
    h1: text(28, 36, 500),
    h2: text(22, 32, 500, { letterSpacing: '-.005em' }),
    h3: text(17, 24, 600),
    h4: text(16, 24, 500),
    subtitle1: text(15, 24, 500),
    subtitle2: text(20, 32, 400, { textWrap: 'pretty' }),
    body1: text(16, 26),
    body2: text(14, 20),
    button: text(14, 20, 500, { textTransform: 'none' }),
    caption: text(13, 20, 500),
  },
  components: { MuiCssBaseline: { styleOverrides: globalStyles }, ...buttons, ...fields, ...surfaces },
})

declare module '@mui/material/Button' {
  interface ButtonPropsVariantOverrides {
    accent: true
    tonal: true
    filled: true
    contained: false
    outlined: false
  }
}
declare module '@mui/material/IconButton' {
  interface IconButtonOwnProps {
    tone?: 'plain' | 'accent' | 'tonal' | undefined
  }
}
declare module '@mui/material/InputBase' {
  interface InputBasePropsSizeOverrides {
    hero: true
  }
  interface InputBaseProps {
    look?: 'field' | 'note' | 'search' | undefined
  }
}
declare module '@mui/material/Dialog' {
  interface DialogProps {
    size?: 'small' | 'medium' | 'form' | 'card' | 'wide' | 'panes' | undefined
  }
}

export { enterAnimation } from './global.ts'
export * from './mixins.ts'
export { matchThemeSwatch, parseThemeColor, seedForThemeColor, THEME_COLOR_SWATCHES, type ThemeSwatch, type ThemeSwatchId } from './presets.ts'
export { paperInk, paperStyle } from './readerPaper.ts'
export { colorVars, DEFAULT_SEED, role, type Seed, SPOT_ROLES, schemeOf, WHITE_THEME, wearColors } from './roles.ts'
export { seedFromPixels } from './seed.ts'
export { shapeVar } from './shapes.ts'
export * from './tokens.ts'
