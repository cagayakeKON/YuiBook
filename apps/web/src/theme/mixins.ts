import type { CSSObject } from '@mui/material/styles'
import type { ShapeName } from '@yuibook/shared'
import { role } from './roles.ts'
import { shapeVar } from './shapes.ts'
import { corner, elevation, motion } from './tokens.ts'

/** 状态层慢慢变淡、变深。按钮自己还有别的 transition 时，把它接在后面。时长单独用一个变量，按下时改它，不影响同一个按钮上别的动作 */
export const stateFade = '--state var(--state-time,.16s)'
/** 状态层：指着时盖 8% 的字色，按下时 12%。按下马上变，松开、移走时慢慢退，手感才跟手 */
export const stateLayer: CSSObject = {
  '--state': '0%',
  backgroundImage: 'linear-gradient(color-mix(in srgb, currentColor var(--state), transparent) 0 0)',
  transition: stateFade,
  '@media (hover: hover)': { '&:hover': { '--state': '8%' } },
  '&:active': { '--state': '12%', '--state-time': '0s' },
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
/** 分段选择里选中的那一段：浮起来的一块白，深色模式里比底亮两级。画在 ::before 里，换一段时能滑过去（ui/useSlide）。外面一条要 isolation */
export const raised = { content: '""', position: 'absolute', zIndex: -1, inset: 0, borderRadius: 'inherit', transformOrigin: '0 0', background: `light-dark(${role('paper')}, color-mix(in srgb, ${role('surface-container-highest')}, ${role('on-surface')} 14%))`, boxShadow: elevation.low } as const
/** 底部面板上边那一小条，表示可以拉下去。写在 ::before 里，面板要有自己的定位 */
export const grip = { content: '""', position: 'absolute', zIndex: 1, top: 8, left: 'calc(50% - 18px)', width: 36, height: 4, borderRadius: corner.tick, background: role('outline-variant'), pointerEvents: 'none' } as const
/** 贴着屏幕下沿的面板怎么进来、怎么走。外面包 Leaving，time 写 SHEET_LEAVE，比动画多一帧，最后一下不会突然没了 */
export const SHEET_LEAVE = 200
export const sheetMotion = { animation: `sheet-in .32s ${motion.arrive}`, '[data-leaving] > &': { animation: `sheet-out .18s ${motion.leave} forwards` } } as const
/** 停在下面的一条，上面接一小段渐变。和 fadeBelow 一对 */
export const fadeAbove = (ground: string, height = 18) => ({ content: '""', position: 'absolute', inset: 'auto 0 100%', height, pointerEvents: 'none', background: `linear-gradient(transparent,${ground})` }) as const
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
/** 下划线。一定要分开写：Safari 26.2 以前不认写在 text-decoration 一行里的虚线、粗细和颜色，会把整行丢掉 */
export const underline = (style: 'solid' | 'dotted', thickness: number, color = 'currentColor') => ({ textDecorationLine: 'underline', textDecorationStyle: style, textDecorationThickness: `${thickness}px`, textDecorationColor: color }) as const
/** 只给 iPad 和 iPhone 的内核用的样式。只有它认得这一条 */
export const onWebKit = '@supports (-webkit-nbsp-mode: space)'

/**
 * 从下面升起来，关掉时再滑回去（配合 ui/Leaving）。
 * 用 transition 不用动画：走到一半又点一下，就从停着的地方折回去，不从头来
 */
export const rising = { transition: `translate .28s ${motion.page}, opacity .08s`, '@starting-style': { opacity: 0, translate: '0 60px' } }
/** 整块滑出屏幕，一路都是实的。边滑边变淡时，面板的字和书里的字会叠在一起，两边都看不清 */
export const sinking = { translate: '0 calc(100% + 24px)', transition: `translate .2s ${motion.leave}` }
