import type { CSSObject } from '@mui/material/styles'
import type { ShapeName } from '@yuibook/shared'
import { role } from './roles.ts'
import { shapeVar } from './shapes.ts'
import { motion } from './tokens.ts'

/** 状态层：指着时盖 8% 的字色，按下时 12% */
export const stateLayer: CSSObject = {
  '--state': '0%',
  backgroundImage: 'linear-gradient(color-mix(in srgb, currentColor var(--state), transparent) 0 0)',
  '@media (hover: hover)': { '&:hover': { '--state': '8%' } },
  '&:active': { '--state': '12%' },
  '&:disabled, &.Mui-disabled': { '--state': '0%' },
}
export const ellipsis: CSSObject = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
export const lineClamp = (lines: number): CSSObject => ({
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: lines,
  overflow: 'hidden',
  overflowWrap: 'anywhere',
})
export const shapeMask = (shape: ShapeName | 'inherit'): CSSObject => {
  const url = shape === 'inherit' ? 'var(--shape)' : shapeVar(shape)
  return { WebkitMask: `${url} center/100% 100% no-repeat`, mask: `${url} center/100% 100% no-repeat` }
}
export const visuallyHidden: CSSObject = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
}
export const hideScrollbar: CSSObject = { scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }
/** 一组行连成一张卡：外角大，行与行之间的角小 */
export const joinedRows = (outer: number, joint: number, child = '> *'): CSSObject => ({
  display: 'grid',
  gap: 2,
  [`& ${child}`]: { borderRadius: joint },
  [`& ${child}:first-of-type`]: { borderTopLeftRadius: outer, borderTopRightRadius: outer },
  [`& ${child}:last-of-type`]: { borderBottomLeftRadius: outer, borderBottomRightRadius: outer },
})
/** 只在手机布局内使用。淡色跟随当前主题，铺到真实页头的下沿。 */
export const phoneBase = {
  'html[data-phone-background=flat] &, html[data-phone-background=tint] &': { background: role('paper') },
  'html[data-phone-background=tint] &': { '--phone-header': `color-mix(in srgb, ${role('primary')} 9%, ${role('paper')})` },
}
export const phonePaper = (height: number) => ({
  background: `radial-gradient(ellipse 95% calc(${height}px + var(--safe-top,0px)) at 95% 0%, color-mix(in srgb,${role('accent')} 16%,transparent),transparent 94%), radial-gradient(ellipse 119% calc(${height}px + var(--safe-top,0px)) at 0% 0%, color-mix(in srgb,${role('primary-container')} 76%,transparent),transparent 98%), ${role('paper')}`,
  ...phoneBase,
})

/** 白底上再垫一块的底色：分段选择、小标签、一行里的加减。深色模式里要再亮一级，不然看不出来 */
export const wellColor = `light-dark(${role('surface-container')}, ${role('surface-container-high')})`
/** 停在上面的一条，下面接一小段渐变：内容滚到它下面时慢慢变淡，不被一刀切断。写在 ::after 里 */
export const fadeBelow = (ground: string, side = 0) => ({ content: '""', position: 'absolute', inset: `100% ${side}px auto`, height: 12, pointerEvents: 'none', background: `linear-gradient(${ground},transparent)` }) as const
/** 深色块：这本书的深色。里面的按钮跟着换颜色 */
export const heroSurface: CSSObject = {
  background: role('hero'),
  color: role('on-hero'),
  '--icon-fg': 'currentColor',
  '--text-fg': role('on-hero'),
  '--tonal-bg': role('hero-2'),
  '--tonal-fg': role('on-hero'),
  // 用字做的印记平时是深底亮字，放在深色块上看不出形状，所以反过来
  '& [data-seal]': { backgroundColor: role('accent'), color: role('on-accent') },
}
/** 词性的颜色。写了 data-class 的元素里，用 --word 和 --word-container */
export const wordColors = (selector = '&'): CSSObject => Object.fromEntries((['noun', 'verb', 'adjective', 'adverb'] as const).map((c) => [`${selector}[data-class=${c}]`, { '--word': role(c), '--word-container': role(`${c}-container`) }]))
/** 选中的一条：淡底色加左边一条短直线。直线不跟着圆角弯，看起来不像括号 */
export const pickedBar = (ground: string, left = 2): CSSObject => ({ background: `linear-gradient(${role('primary')} 0 0) ${left}px 50%/3px calc(100% - 26px) no-repeat, ${ground}` })
/** 点击范围比看得见的大，手指按得准。并排挨着的只往上下放大，写 x = 0 */
export const hitArea = (y: number, x = y): CSSObject => ({ '&::after': { content: '""', position: 'absolute', inset: `${-y}px ${-x}px` } })
/** 只给 iPad 和 iPhone 的内核用的样式。只有它认得这一条 */
export const onWebKit = '@supports (-webkit-nbsp-mode: space)'

/**
 * 从下面升起来，关掉时再滑回去（配合 ui/Leaving）。
 * 用 transition 不用动画：走到一半又点一下，就从停着的地方折回去，不从头来
 */
const below = { opacity: 0, translate: '0 60px' }
export const rising = { transition: `translate .28s ${motion.page}, opacity .08s`, '@starting-style': below }
export const sinking = { ...below, transition: `translate .2s ${motion.page}, opacity .2s ${motion.page}` }
