export interface LayoutInput {
  width: number
  height: number
  /** 翻页时给可见的播放条留出空间，收起后还给正文。 */
  reservePlayer?: boolean
  /** 临时打开排版栏时预览收起后真正使用的字号。 */
  previewSize?: number
  /** 右侧的解析开着 */
  open: boolean
  /** 一页一页翻，不是往下滚 */
  paged: boolean
  /** 字号的档位 */
  zoom: number
  ruby: boolean
  /** 解析占屏幕多宽，0 到 1 */
  ratio: number
}
export interface ReaderLayout {
  /** 横屏：解析在右侧。竖屏：解析在独立底部面板 */
  side: boolean
  /** 一页一页翻，不是往下滚 */
  paged: boolean
  /** 一次看两页 */
  two: boolean
  /** 两边太窄，放不下翻页的按钮 */
  tight: boolean
  fontSize: number
  lineHeight: number
  panelFont: number
  /** 解析占的宽度，没开是 0 */
  panel: number
  /** 正文一屏的宽和高 */
  width: number
  height: number
  pad: number
  top: number
  /** 扉页的宽度 */
  plate: number
}

export const PANEL_MIN = 344
/** 竖屏时播放条占的高度，和它上面那一行翻页按钮的高度 */
export const PLAYER = 104
export const FOOT = 44
export const PAGE_MIN = 380
/** 解析和正文都要留出能读的宽度 */
export const clampRatio = (ratio: number, width: number): number => Math.max(PANEL_MIN / width, Math.min(1 - PAGE_MIN / width, ratio))

/**
 * 以前没有拖过时，两边、上下都存成一半。现在没有拖过的各有自己的大小，所以存着正好一半的，当作没有拖过。
 * 自己拖的几乎不会正好停在一半，不用改存着的数据。
 */
export const UNSET = 0.5
/** 自己拖的正好停在一半时，挪开一点点，不当成没有拖过 */
export const chosenRatio = (ratio: number): number => (ratio === UNSET ? UNSET + 0.001 : ratio)
/** 没有拖过时右边一栏占多少：大部分留给正文，词语放得下两栏就够 */
export const sideRatio = (kept: number, width: number): number => clampRatio(kept === UNSET ? Math.max(424, Math.min(560, width * 0.36)) / width : kept, width)

/** 竖屏时，正文和解释之间那一条的高度：朗读原句、收藏、更多、关闭 */
export const SPLIT_BAR = 48
/** 书眉，和至少要看得见的两三行正文 */
const SPLIT_KEEP = 70 + 116
export const SPLIT_MIN = 0.26
/** 竖屏时下面的解释能占到多高。再高就看不到原句了 */
export const splitMax = (height: number): number => Math.max(SPLIT_MIN + 0.08, Math.min(0.8, 1 - (SPLIT_BAR + SPLIT_KEEP) / height))
export const clampSplit = (ratio: number, height: number): number => Math.max(SPLIT_MIN, Math.min(splitMax(height), ratio))
/** 没有拖过时下面占多少。手机矮，译文、几个标签和下面一行都要地方，多给一些；平板一半就够 */
export const splitRatio = (kept: number, height: number): number => clampSplit(kept === UNSET && height < 1000 ? 0.65 : kept, height)
/**
 * 不方便拖的，点一下那条线：不在平时的高度就回到平时；已经在了，平板升到最高，
 * 手机平时就快到最高了，换成一半，多看几行原文。
 */
export function splitTapped(ratio: number, height: number): number {
  if (Math.abs(ratio - splitRatio(UNSET, height)) > 0.02) return UNSET
  const max = splitMax(height)
  return max - ratio > 0.12 ? max : chosenRatio(clampSplit(UNSET, height))
}

/** 横着拿、又不太窄，解析才放得到旁边 */
export const isSide = (width: number, height: number): boolean => width > height && width >= 640
/** 竖着又很矮的窗口，去掉播放条放不下一页，只能往下滚 */
export const canPage = (width: number, height: number): boolean => isSide(width, height) || height >= 480

/** 播放条放不放得下循环、跟读和声音的名字。放不下的在声音面板里 */
export const isBarFull = ({ side, tight, pad, width }: Pick<ReaderLayout, 'side' | 'tight' | 'pad' | 'width'>): boolean => width - 2 * barMargin({ side, tight, pad }) >= 760
/** 倍速与相邻按钮分开，窄栏在声音面板里调。 */
export const barHasRate = (layout: ReaderLayout) => layout.width - 2 * barMargin(layout) >= (layout.side ? 456 : 362)
/** 播放条最宽到这里，再宽就放在中间 */
export const BAR_MAX = 1120
/** 播放条的边距独立于正文行长。 */
export const barMargin = ({ side, tight, pad }: Pick<ReaderLayout, 'side' | 'tight' | 'pad'>): number => (!side ? 8 : tight ? 18 : Math.min(64, pad))

/** 正文大小随可用行宽逐渐增加。导航、播放器的断点不决定字号。 */
export function readingSize(lineWidth: number, side: boolean, low: boolean): number {
  const growth = Math.max(0, Math.min(1, (lineWidth - 342) / 310))
  return low ? 19 : Math.round(20 + growth * (side ? 3 : 5))
}

/** 往下滚时打开解析，正文两边至少还留这么多才保持原来的行宽（2026-12-26） */
const SPARE_PAD = 96

/** 每种屏幕单独定字号、行宽和行距；版心一行约 17 到 30 个字 */
export function computeLayout({ width: W, height: H, open, zoom, ruby, ratio, ...input }: LayoutInput): ReaderLayout {
  const side = isSide(W, H)
  const paged = input.paged && canPage(W, H)
  const low = H < 500
  const panel = side && open ? Math.round(Math.max(PANEL_MIN, Math.min(W - PAGE_MIN, W * ratio))) : 0
  const width = W - panel
  // 手机横着拿：一栏太宽又只有几行，分成两栏，一屏看到的字多一倍
  const two = side && paged && !open && W >= (low ? 720 : 900)
  const margin = Math.max(0.055, Math.min(0.072, 0.055 + (W - 1200) / 14000))
  const gutter = two ? Math.max(low ? 40 : 50, W * margin) : Math.max(side ? 30 : 24, open && side ? width * margin * 2 : 0)
  const base = readingSize(width / (two ? 2 : 1) - 2 * gutter, side, low)
  const fontSize = input.previewSize ?? Math.max(15, base + zoom * 2)
  const panelFont = Math.max(14, 17 + (side ? 0 : Math.round((base - 20) * 0.4)) + zoom)
  /** 一行最多几个字。横屏往下滚时只有一栏，放宽一些，两边才不会太空 */
  const line = !side ? 26 : paged ? 30 : W < 1600 ? 38 : 42
  const middle = (width - fontSize * line) / 2
  // 横屏往下滚：打开解析先从两边的留白里让，还剩得下 SPARE_PAD 就不改行宽，字不用重新换行。右栏的宽度是单数时也不凑整，差一个像素也会换行
  const pad = side && !paged && middle >= (open ? SPARE_PAD : gutter) ? middle : Math.round(two ? gutter : Math.max(gutter, middle))
  const tight = pad < 48
  const top = low ? 56 : side ? Math.max(72, H * 0.115) : 70 + (base - 20) * 3
  // 竖屏的播放条有两行；两边放不下翻页按钮时，按钮和页数在它上面再占一行
  const full = low ? 74 : side ? Math.max(72, H * 0.12) : tight ? PLAYER + FOOT + 4 : PLAYER + 24
  // 宽屏保留上下对称的页边距，播放条放在下页边距里，显示和收起都不会重新分页。
  const bottom = !side && input.reservePlayer === false ? (tight ? FOOT + 8 : 28) : full
  return {
    side,
    paged,
    two,
    tight,
    fontSize,
    lineHeight: low ? 1.85 : side || ruby ? 2.05 : 1.9 + (base - 20) * 0.03,
    panelFont,
    panel,
    width,
    height: H - top - bottom,
    pad,
    top,
    plate: two ? W / 2 : width,
  }
}
