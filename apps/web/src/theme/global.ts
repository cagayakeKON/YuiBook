import type { CSSObject } from '@mui/material/styles'
import { chartVars, colorVars, type Role, role, DEFAULT_SEED as SEED, schemeOf } from './roles.ts'
import { shapeVars } from './shapes.ts'
import { fonts, motion } from './tokens.ts'

/** 换书时渐变的颜色。登记成颜色类型，浏览器才会算中间色 */
const FADING: Role[] = ['hero', 'hero-2', 'accent', 'on-accent', 'primary', 'primary-container', 'on-primary-container', 'secondary-container', 'paper', 'surface', 'surface-container', 'surface-container-low']
const registered = Object.fromEntries(FADING.map((r) => [`@property --${r}`, { syntax: '"<color>"', inherits: 'true', initialValue: schemeOf(SEED)[r][0] }]))

export const globalStyles: CSSObject = {
  ...registered,
  ':root': { colorScheme: 'light dark', ...shapeVars, ...colorVars(SEED), ...chartVars, '--shape': 'var(--shape-sunny)' },
  ':root[data-theme=light]': { colorScheme: 'light' },
  ':root[data-theme=dark]': { colorScheme: 'dark' },
  // 刚打开页面时不渐变，免得深色模式下先闪一下白
  ':root[data-ready]': { transition: FADING.map((r) => `--${r} .5s`).join(',') },
  // 提示浮在导航、播放条或选择栏的上面
  ':root[data-toast=page]': { '--toast-base': '24px' },
  ':root[data-toast=page-bar]': { '--toast-base': '112px' },
  ':root[data-toast=reader]': { '--toast-base': '104px' },
  '@media (max-width:599.95px)': { ':root[data-toast=page]': { '--toast-base': '84px' }, ':root[data-toast=page-bar]': { '--toast-base': '156px' } },
  ':root[data-toast-lift]': { '--toast-lift': '76px' },
  '*, *::before, *::after': { boxSizing: 'border-box', minWidth: 0 },
  'html, body, #root': { height: '100%', WebkitTextSizeAdjust: '100%', textSizeAdjust: '100%' },
  body: { margin: 0, overflow: 'hidden', background: role('surface'), color: role('on-surface'), textSpacingTrim: 'trim-start', WebkitFontSmoothing: 'antialiased' },
  'h1, h2, h3, p, ul, ol': { margin: 0 },
  'ul, ol': { padding: 0, listStyle: 'none' },
  'i, em': { fontStyle: 'normal' },
  q: { quotes: 'none' },
  'svg text': { fontFamily: fonts.mincho },
  '[hidden]': { display: 'none !important' },
  ':focus-visible': { outline: `2px solid ${role('primary')}`, outlineOffset: 3 },
  '::selection': { background: `color-mix(in srgb, ${role('accent')} 45%, transparent)` },
  rt: { userSelect: 'none', WebkitUserSelect: 'none' },
  // 换画面时，同一样东西从旧位置长到新位置
  '::view-transition-group(*)': { animationDuration: '.5s', animationTimingFunction: 'cubic-bezier(.3,0,.1,1)' },
  '::view-transition-old(*), ::view-transition-new(*)': { height: '100%', objectFit: 'cover', overflow: 'clip', animationDuration: '.36s' },
  '::view-transition-group(book), ::view-transition-group(book-page)': { zIndex: 2 },
  '@keyframes enter': { from: { opacity: 0, transform: 'translateY(12px)' } },
  '@keyframes rise': { from: { opacity: 0, transform: 'translateY(40px)' } },
  '@keyframes pop': { from: { opacity: 0, transform: 'scale(.94)' } },
  '@keyframes lift': { from: { transform: 'translateY(5px)' } },
  '@keyframes indicator': { from: { opacity: 0, transform: 'scale(.4,1)' } },
  '@keyframes slide-in': { from: { opacity: 0, transform: 'translateX(60px)' } },
  '@media (prefers-reduced-motion: reduce)': {
    '*, *::before, *::after': { animation: 'none !important', transition: 'none !important' },
    ':root[data-ready]': { transition: 'none' },
  },
}
export const enterAnimation = `enter .32s ${motion.ease}`
