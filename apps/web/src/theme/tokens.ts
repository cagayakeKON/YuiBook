import type { Language } from '@yuibook/languages'

/** 圆角按大小嵌套：外 28，里 20，行 12，书 6。间距都是 4 的倍数 */
export const radius = { outer: 28, inner: 20, field: 16, row: 12, small: 8, book: 6, joint: 4 } as const

export const elevation = {
  low: '0 1px 2px #0000001f',
  bar: '0 1px 2px #0000002e, 0 4px 14px #0000001f',
  float: '0 2px 4px #0000002e, 0 10px 32px #0000002e',
  book: '0 1px 2px #0003, 0 8px 20px -8px #0000004d',
  bookLifted: '0 2px 4px #0003, 0 18px 32px -12px #0006',
} as const

export const motion = {
  ease: 'cubic-bezier(.2,0,0,1)',
  page: 'cubic-bezier(.3,.7,.2,1)',
} as const

export const scrim = '#00000052'

/** 界面的字用无衬线体，书里的字用书的字体 */
export const fonts = {
  // --marks 只在中文界面里有：“”和……用中文字体的，不然省略号沉在底下，引号也太窄
  ui: 'var(--marks,"Google Sans Flex Variable"),"Google Sans Flex Variable","Noto Sans SC Variable","PingFang SC","Microsoft YaHei",sans-serif',
  mincho: '"Shippori Mincho","Yu Mincho","Hiragino Mincho ProN",serif',
  literata: '"Literata Variable",Georgia,serif',
  gothic: '"Google Sans Flex Variable","Noto Sans JP Variable","Hiragino Sans","Yu Gothic",sans-serif',
} as const
export const bookFont = (l: Language): string => fonts[l.font]

/** 导航栏的宽度。画面从它右边开始 */
export const rail = { phone: 0, narrow: 88, slim: 104, wide: 256 } as const
export const SAFE_BOTTOM = 'env(safe-area-inset-bottom,0px)'
