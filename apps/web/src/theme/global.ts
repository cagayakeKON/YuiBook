import marks from '@fontsource-variable/noto-sans-sc/files/noto-sans-sc-latin-wght-normal.woff2?url'
import type { CSSObject } from '@mui/material/styles'
import { chartVars, colorVars, type Role, role, DEFAULT_SEED as SEED, schemeOf } from './roles.ts'
import { shapeVars } from './shapes.ts'
import { fonts, miniPlayer, motion, PHONE_TABS, radius } from './tokens.ts'

/** 换书时渐变的颜色。登记成颜色类型，浏览器才会算中间色 */
const FADING: Role[] = ['hero', 'hero-2', 'accent', 'on-accent', 'primary', 'primary-container', 'on-primary-container', 'secondary-container', 'paper', 'surface', 'surface-container', 'surface-container-low']
const registered = Object.fromEntries(FADING.map((r) => [`@property --${r}`, { syntax: '"<color>"', inherits: 'true', initialValue: schemeOf(SEED)[r][0] }]))

export const globalStyles: CSSObject = {
  ...registered,
  '@font-face': { fontFamily: '"Chinese Marks"', src: `url("${marks}") format("woff2")`, fontWeight: '100 900', fontDisplay: 'swap', unicodeRange: 'U+201C-201D,U+2026' },
  ':root:lang(zh)': { '--marks': '"Chinese Marks"' },
  ':root': { colorScheme: 'light dark', backgroundColor: role('surface'), ...shapeVars, ...colorVars(SEED), ...chartVars, '--shape': 'var(--shape-sunny)' },
  ':root[data-theme=light]': { colorScheme: 'light' },
  ':root[data-theme=dark]': { colorScheme: 'dark' },
  // 刚打开页面时不渐变，免得深色模式下先闪一下白
  // 合书时也不渐变：渐变的每一帧，整章的字都要重算一遍样式，过场就卡了
  ':root[data-ready]:not([data-passage])': { transition: FADING.map((r) => `--${r} .5s`).join(',') },
  // 提示浮在导航、播放条或选择栏的上面。只写在用得到的几样东西（data-toast-room）上：
  // 写在 :root 上会往下传，换一次位置，一整章的字都要重算样式、重新排版（WebKit 上 50 到 150 毫秒）
  ':root[data-toast=page] [data-toast-room]': { '--toast-base': '24px' },
  ':root[data-toast=page-bar] [data-toast-room]': { '--toast-base': '112px' },
  ':root[data-toast=reader] [data-toast-room]': { '--toast-base': '104px' },
  // 竖屏播放条连底边高 104px，提示和播放条之间留 12px。
  ':root[data-toast=reader]:has([data-reader-player][data-tall]) [data-toast-room]': { '--toast-base': '116px' },
  ':root[data-toast=reader]:has([data-reader-popup-low]) [data-toast-room]': { '--toast-top': '72px', '--toast-bottom': 'auto' },
  // 解释下面是上一句、下一句，不盖住
  ':root[data-toast=reader]:has([data-analysis-sheet]) [data-toast-room]': { '--toast-base': '64px' },
  ':root[data-toast=reader-panel] [data-toast-room]': { '--toast-base': '68px', '--toast-lift': '0px' },
  // 设置这类大的弹窗：放在弹窗里面的下边，不压在它的边上
  ':root[data-toast=dialog] [data-toast-room]': { '--toast-base': 'calc((100dvh - min(900px,100dvh - 32px))/2 + 20px)', '--toast-lift': '0px' },
  ':root[data-toast=reader-top] [data-toast-room]': { '--toast-top': '16px', '--toast-bottom': 'auto' },
  '@media (max-width:599.95px)': {
    ':root[data-toast=page] [data-toast-room]': { '--toast-base': `${PHONE_TABS + 16}px` },
    ':root[data-toast=page-bar] [data-toast-room]': { '--toast-base': `${miniPlayer.phone.bottom + miniPlayer.phone.height + 16}px` },
    ':root[data-keyboard][data-toast=page] [data-toast-room], :root[data-keyboard][data-toast=page-bar] [data-toast-room]': { '--toast-base': '16px' },
  },
  '@media (max-width:719.95px)': { ':root[data-toast=dialog] [data-toast-room]': { '--toast-base': '20px' } },
  ':root[data-toast-lift] [data-toast-room]': { '--toast-lift': '76px' },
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
  '::view-transition-group(*)': { animationDuration: '.38s', animationTimingFunction: 'cubic-bezier(.3,0,.1,1)' },
  '::view-transition-old(*), ::view-transition-new(*)': { height: '100%', objectFit: 'cover', overflow: 'clip', animationDuration: '.24s' },
  '::view-transition-group(book)': { zIndex: 2 },
  // 封面和扉页的画取景不一样，慢慢叠着换会有两个影子。旧的留在下面不变淡，新的很快盖上去。
  // 浏览器自带的动画会把两张加亮叠在一起，所以换成自己的 arrive
  '::view-transition-old(book)': { animation: 'none', mixBlendMode: 'normal' },
  '::view-transition-new(book)': { animation: 'arrive .12s both', mixBlendMode: 'normal' },
  // 停在正文中间打开时没有扉页可长，封面自己淡掉，不能一直盖在字上
  '::view-transition-old(book):only-child': { animation: 'gone .14s both' },
  // 换摊开的书也一样：书脊和封面取景不同，新的很快盖上去，不叠出两个影子
  ':root[data-swap]::view-transition-old(*)': { animation: 'none', mixBlendMode: 'normal' },
  ':root[data-swap]::view-transition-new(*)': { animation: 'arrive .14s both', mixBlendMode: 'normal' },
  ':root[data-swap]::view-transition-old(*):only-child': { animation: 'gone .14s both' },
  // 新书先在纸页上方摊开，快盖住原来的封面时旧书再合回去，左边不会突然空一块。
  '::view-transition-group(book-unfold)': { zIndex: 2, animationDuration: '.3s' },
  '::view-transition-group(book-fold)': { zIndex: 1, animationDuration: '.22s', animationDelay: '.16s', animationFillMode: 'both' },
  ':root[data-swap]::view-transition-new(book-fold)': { animationDelay: '.2s' },
  // 播放条和书眉一直在封面上面，不会先被盖住再跳出来
  '::view-transition-group(reader-bar), ::view-transition-group(reader-head)': { zIndex: 3 },
  // 合书时飞着的封面（passage.ts）。里面是照原样画的一份，按原来那个画面的宽度排
  '[data-passage-ghost]': { position: 'fixed', zIndex: 2, pointerEvents: 'none', transformOrigin: '0 0', contain: 'layout style', '&[data-flying]': { overflow: 'hidden', borderRadius: radius.outer } },
  '[data-passage-ghost] > *': { position: 'absolute', top: 0, left: 0, container: 'page / inline-size' },
  ':root[data-fade]::view-transition-group(*), :root[data-fade]::view-transition-old(*), :root[data-fade]::view-transition-new(*)': { animationDuration: '.2s' },
  ':root[data-instant], :root[data-instant] *, :root[data-instant] *::before, :root[data-instant] *::after': { transition: 'none !important' },
  '@keyframes arrive': { from: { opacity: 0 } },
  '@keyframes gone': { to: { opacity: 0 } },
  '@keyframes enter': { from: { opacity: 0, transform: 'translateY(12px)' } },
  '@keyframes rise': { from: { opacity: 0, transform: 'translateY(40px)' } },
  '@keyframes pop': { from: { opacity: 0, transform: 'scale(.94)' } },
  '@keyframes lift': { from: { transform: 'translateY(5px)' } },
  '@keyframes indicator': { from: { opacity: 0, transform: 'scale(.4,1)' } },
  // 位置照旧慢慢停下，字先显出来：点一句以后马上看得见是哪一句的译文
  '@keyframes slide-in': { from: { opacity: 0, transform: 'translateX(60px)' }, '20%': { opacity: 1 } },
  '@keyframes slide-out': { to: { opacity: 0, transform: 'translateX(60px)' } },
  '@keyframes drop': { to: { opacity: 0, transform: 'translateY(6px)' } },
  '@media (prefers-reduced-motion: reduce)': {
    '*, *::before, *::after': { animation: 'none !important', transition: 'none !important' },
    ':root[data-ready]:not([data-passage])': { transition: 'none' },
  },
}
export const enterAnimation = `enter .32s ${motion.ease}`
