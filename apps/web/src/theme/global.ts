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
  // 登记成百分比，指着、按下的那层颜色才能慢慢变。子元素要接着用，所以往下传
  '@property --state': { syntax: '"<percentage>"', inherits: 'true', initialValue: '0%' },
  '@font-face': { fontFamily: '"Chinese Marks"', src: `url("${marks}") format("woff2")`, fontWeight: '100 900', fontDisplay: 'swap', unicodeRange: 'U+201C-201D,U+2026' },
  ':root:lang(zh)': { '--marks': '"Chinese Marks"' },
  ':root': { colorScheme: 'light dark', backgroundColor: role('surface'), ...shapeVars, ...colorVars(SEED), ...chartVars, '--shape': 'var(--shape-sunny)' },
  ':root[data-theme=light]': { colorScheme: 'light' },
  ':root[data-theme=dark]': { colorScheme: 'dark' },
  // 刚打开页面时不渐变，免得深色模式下先闪一下白
  // 合书时也不渐变：渐变的每一帧，整章的字都要重算一遍样式，过场就卡了
  // 书架原位换书只淡出旧画，整页继承的主题变量一次更新，避免每一帧重绘整个书架。
  ':root[data-ready]:not([data-passage]):not(:has([data-shelf-changing]))': { transition: FADING.map((r) => `--${r} .5s`).join(',') },
  // 提示浮在导航、播放条或选择栏的上面。只写在用得到的几样东西（data-toast-room）上：
  // 写在 :root 上会往下传，换一次位置，一整章的字都要重算样式、重新排版（WebKit 上 50 到 150 毫秒）
  ':root[data-toast=page] [data-toast-room]': { '--toast-base': '24px' },
  ':root[data-toast=page-bar] [data-toast-room]': { '--toast-base': '112px' },
  // 占满画面、下面有一排大按钮的
  ':root[data-toast=page-foot] [data-toast-room]': { '--toast-base': '120px' },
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
  // 两张画的圆角裁得不一样，叠在一起角就成了方的，最后一下才变圆。由外面这一层来裁，一路都是圆的
  '::view-transition-image-pair(book)': { overflow: 'clip', borderRadius: radius.outer, animation: 'corners .38s cubic-bezier(.3,0,.1,1)' },
  '@keyframes corners': { from: { borderRadius: radius.small } },
  // 停在正文中间打开时没有扉页可长，封面自己淡掉，不能一直盖在字上
  '::view-transition-old(book):only-child': { animation: 'gone .14s both' },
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
  // 收起时整块滑出去，一路都是实的，字不会叠在书的字上
  '@keyframes slide-out': { to: { transform: 'translateX(100%)' } },
  // 弹窗：先变实，再慢慢停稳。变淡的时间只占前面一小段，后面的字不会透上来
  '@keyframes settle': { from: { opacity: 0, transform: 'translateY(14px)' }, '35%': { opacity: 1 } },
  '@keyframes settle-card': { from: { opacity: 0, transform: 'scale(.95)' }, '35%': { opacity: 1 } },
  // 往里走一层，新的一页从右边来。退回去的那一半在 ui/turnPage
  '@keyframes deeper': { from: { opacity: 0, transform: 'translateX(28px)' }, '45%': { opacity: 1 } },
  // 贴着屏幕下沿的面板，从下沿滑上来，再滑回去
  '@keyframes sheet-in': { from: { transform: 'translateY(100%)' } },
  '@keyframes sheet-out': { to: { transform: 'translateY(100%)' } },
  '@keyframes drop': { to: { opacity: 0, transform: 'translateY(6px)' } },
  '@media (prefers-reduced-motion: reduce)': {
    '*, *::before, *::after': { animation: 'none !important', transition: 'none !important' },
    ':root[data-ready]': { transition: 'none !important' },
  },
}
export const enterAnimation = `enter .32s ${motion.ease}`
