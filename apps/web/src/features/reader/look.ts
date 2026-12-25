import type { CSSObject } from '@mui/material/styles'
import { corner, role, wordColors } from '../../theme/index.ts'

/**
 * 解释里的字号：n 是字号没有调过时的像素，调了字号一起变。右边一栏和上下分开的都用它。
 * 标签、读音这些本来就小的字，字号调小时也不再变小。
 */
export const size = (n: number): string => (n < 13 ? `max(${n}px,calc(var(--unit) * ${n}))` : `calc(var(--unit) * ${n})`)
/** 写在最外面一层上 */
export const unit = { '--unit': 'max(.93px,calc((var(--panel-font) - 3px) / 14))' }

/** 分开两段的细线 */
export const RULE = `color-mix(in srgb, ${role('outline-variant')} 50%, transparent)`
/** 选中的一格、一段：很淡的一层书的颜色 */
export const PICKED = `color-mix(in srgb, ${role('primary-container')} 56%, ${role('paper')})`
export const hovered: CSSObject = { '@media (hover: hover)': { '&:not([data-on]):has(> .pick:hover)': { background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)` } } }

/**
 * 一格的骨架：整格是一个按钮，用来选中；喇叭、收藏、查询浮在它上面，各点各的。几种排法在后面接着写自己的。
 * --key 是一个按钮的宽：鼠标 33，手指 44。选中以后才出现的两个按钮，地方一直留着，选中时什么都不动。
 * --spare 是鼠标的按钮离 44 还差多少，往外面没有东西的一边补，挨着的两个最多互相占五像素，碰不到图标。
 */
export const cell: CSSObject = {
  '--key': '33px',
  '--spare': '11px',
  '@media (pointer: coarse)': { '--key': '44px', '--spare': '0px' },
  position: 'relative',
  minWidth: 0,
  // 用键盘走到、回来时滚到它，不贴着边
  scrollMarginBlock: 12,
  ...wordColors(),
  '& > .pick': { width: '100%', height: '100%', color: role('on-surface'), textAlign: 'left', borderRadius: 'inherit', '&.Mui-focusVisible': { outlineOffset: -2 } },
  '& > .sound, & > .acts': { position: 'absolute', zIndex: 1, display: 'flex' },
  '& button.key, & .sound button, & .acts button': { width: 'var(--key)', height: 'max(38px,var(--key))', flex: 'none' },
  '& .sound button::after': { inset: 'calc(var(--spare) * -.28)', right: 'calc(var(--spare) * -.73)' },
  '& .acts button::after': { inset: 'calc(var(--spare) * -.28) calc(var(--spare) * -.5)' },
  '& .acts button:not(:last-of-type)::after': { left: 'calc(var(--spare) * -1)', right: 0 },
  // 平时安静：和正文的颜色离得近一点。选中、出声时用词自己的颜色
  '& .sound button': { color: `color-mix(in srgb, var(--word, ${role('on-surface-variant')}) 38%, ${role('on-surface-variant')})` },
  '&[data-on] .sound button, & .sound button[data-state=sounding]': { color: `var(--word, ${role('on-surface')})` },
  '& .acts button': { color: role('primary') },
  // 收藏过的，没选中时也看得出：和选中以后的书签在同一个地方
  '& .kept': { position: 'absolute', color: role('primary'), opacity: 0.8 },
  '& .reading': { display: 'block', fontSize: size(12), lineHeight: 1.36, fontWeight: 500, letterSpacing: '.024em', color: role('on-surface-variant'), overflowWrap: 'anywhere' },
  '& .lemma': { display: 'block', fontSize: size(19), lineHeight: 1.37, fontWeight: 650, color: `var(--word, ${role('on-surface')})`, overflowWrap: 'anywhere' },
  // 音标写在下面的语言，字母要的地方多，小半号
  '&[data-below] .reading': { fontSize: size(13), letterSpacing: '.01em', fontWeight: 400 },
  '&[data-below] .lemma': { fontSize: size(18.5), lineHeight: 1.28, fontWeight: 600, hyphens: 'auto' },
  '& .meaning': { fontSize: size(14), lineHeight: 1.5, overflowWrap: 'anywhere' },
  // 写法、变形、音标接着往下写，只在它们之间换行，不把“进行式”拆成两截
  '& .form': { fontSize: size(12), lineHeight: 1.55, color: role('on-surface-variant'), overflowWrap: 'anywhere', '& > span': { display: 'inline', fontSize: 'inherit', lineHeight: 'inherit', wordBreak: 'keep-all' }, '& b': { display: 'inline-block', maxWidth: '100%', fontSize: '1.08em', color: 'inherit' } },
  // 英语的写法和变形中间空一格就够，点写在行尾、行首都多余
  '&[data-below] .form': { '& b': { marginRight: 7 }, '& b + i::before': { content: 'none' } },
  '&& [data-tinted]': { padding: '0 5px', fontSize: size(11.5), lineHeight: 1.62, borderRadius: corner.joint, background: `color-mix(in srgb, var(--word, ${role('on-surface')}) 7%, ${role('paper')})`, '& > span + span[aria-hidden]:not(:first-of-type)': { marginLeft: 5, paddingLeft: 5 } },
}
