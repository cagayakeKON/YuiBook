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
  /** 底部面板和卡片弹窗：进来时一下就到、慢慢停住，出去时越走越快 */
  arrive: 'cubic-bezier(.05,.7,.1,1)',
  leave: 'cubic-bezier(.3,0,.8,.15)',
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
/** 译文写成正文时的衬线字体，按解释语言选。中文用设备上有的宋体，不另外下载 */
export const proseFont = (native: string): string => ({ ja: fonts.mincho, en: fonts.literata })[native] ?? '"Source Han Serif SC","Noto Serif CJK SC","Songti SC",SimSun,serif'

/** 导航栏的宽度。画面从它右边开始 */
export const rail = { phone: 0, narrow: 88, slim: 104, wide: 256 } as const
/** 手机底部仅图标导航条的高度（不含底部安全区） */
export const PHONE_TABS = 68
export const SAFE_TOP = 'var(--safe-top, env(safe-area-inset-top, 0px))'
export const SAFE_BOTTOM = 'var(--safe-bottom, env(safe-area-inset-bottom, 0px))'
export const SAFE_LEFT = 'var(--safe-left, env(safe-area-inset-left, 0px))'
export const SAFE_RIGHT = 'var(--safe-right, env(safe-area-inset-right, 0px))'
export const PHONE_TABS_HEIGHT = `calc(${PHONE_TABS}px + ${SAFE_BOTTOM})`
/** 手机底栏当前实际占位高度：软键盘展开时由外壳置为 0px，关闭后自动恢复 */
export const PHONE_TABS_SPACE = `var(--phone-tabs-space, ${PHONE_TABS_HEIGHT})`
/** 后台小播放条在各断点下的几何尺寸，由 MiniPlayer 和 Shell 共用 */
export const miniPlayer = {
  phone: { height: 64, bottom: PHONE_TABS + 8, gap: 8 },
  wide: { height: 72, bottom: 24, gap: 8 },
  short: { height: 60, bottom: 12, gap: 8 },
} as const
/** 外壳为后台小播放条留出的底部空间（手机端叠加在 PHONE_TABS_HEIGHT 之上，宽屏端含安全区） */
export const miniPlayerSpace = {
  phone: `${miniPlayer.phone.bottom - PHONE_TABS + miniPlayer.phone.height + miniPlayer.phone.gap}px`,
  wide: `calc(${miniPlayer.wide.bottom + miniPlayer.wide.height + miniPlayer.wide.gap}px + ${SAFE_BOTTOM})`,
  short: `calc(${miniPlayer.short.bottom + miniPlayer.short.height + miniPlayer.short.gap}px + ${SAFE_BOTTOM})`,
} as const

/** 功能界面的字号和圆角。保留现有书页的排版尺寸。 */
export const typeSize = {
  labelTiny: 11,
  labelSmall: 12,
  captionSmall: 13,
  caption: 14,
  bodySmall: 15,
  body: 16,
  bodyLarge: 17,
  subtitle: 18,
  subtitleLarge: 19,
  titleSmall: 20,
  titleMedium: 21,
  title: 22,
  titleLarge: 24,
  headingSmall: 26,
  pageTitle: 27,
  heading: 28,
  headingMedium: 30,
  headingLarge: 32,
  displaySmall: 36,
  display: 38,
  displayLarge: 40,
} as const
export const corner = { ...radius, compactControl: 13, compactPanel: 19, phoneButton: 23, tick: 2, indicator: 3, chip: 10, pillSmall: 11, control: 14, panel: 18, pill: 22, surface: 24, surfaceLarge: 26, large: 30, player: 34, round: 36, bookSmall: 5, action: 40, capsule: 99 } as const
