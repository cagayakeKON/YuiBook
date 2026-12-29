import { styled } from '@mui/material/styles'

/** 24×24 的线条图标，和原型用的是同一套 */
const PATHS = {
  palette: 'M12 3a9 9 0 1 0 0 18c3.5 0 3-2 2.3-3.4-.8-1.6.3-3 2.3-3H18c5 0 4.1-11.6-6-11.6ZM6.9 11h.3m2.3-3.7h.3m4.2-.2h.3m3 3h.3',
  storage: 'M3 14l2.7-9h12.6l2.7 9m-18 0h18v5H3zM6.5 16.5h.1m3 0h.1',
  logs: 'M14 2H5v20h14V7ZM14 2v6h5M8 12h8m-8 4h6',
  cloudDone: 'M7 18H6a4.5 4.5 0 0 1-.8-9A7 7 0 0 1 19 10a4 4 0 0 1-1 8h-1m-9-3 3 3 5-6',
  chevronLeft: 'M14.5 5.5L8 12l6.5 6.5',
  chevronRight: 'M9.5 5.5L16 12l-6.5 6.5',
  back: 'M19.5 12H5M11 5.8L4.8 12l6.2 6.2',
  send: 'M12 19V5.5M6 11l6-6 6 6',
  chevronDown: 'M7.5 10l4.5 4.5 4.5-4.5',
  chevronUp: 'M7.5 14.5L12 10l4.5 4.5',
  play: 'M8 5.5l10.5 6.5L8 18.5z',
  pause: 'M7.5 6h3v12h-3zM13.5 6h3v12h-3z',
  previous: 'M17.5 6.5L9.5 12l8 5.5zM6.5 6.5v11',
  next: 'M6.5 6.5l8 5.5-8 5.5zM17.5 6.5v11',
  speak: 'M4.5 9.8v4.4h3L11.5 18V6L7.5 9.8zM15.5 9a4.2 4.2 0 0 1 0 6',
  /** 收藏用 bookmark，夹在书里的书签用 ribbon */
  bookmark: 'M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1z',
  ribbon: 'M7 3.8h10a2 2 0 0 1 2 2v12.4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.8a2 2 0 0 1 2-2zM10.6 3.8v8.4l2.7-2.1 2.7 2.1V3.8',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  search: 'M10.5 4.5a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM15 15l5 5',
  /** 查询：问一句。放大镜只用来在书里、书架上、收藏里找 */
  ask: 'M6 4.5h12a2.5 2.5 0 0 1 2.5 2.5v7.5A2.5 2.5 0 0 1 18 17h-5.5L8 20.5V17H6a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 6 4.5zM10 9a2 2 0 1 1 2.9 1.8c-.6.3-.9.6-.9 1.2M12 14.3h.01',
  warning: 'M10.7 4.2a1.5 1.5 0 0 1 2.6 0l8 14A1.5 1.5 0 0 1 20 20.5H4a1.5 1.5 0 0 1-1.3-2.3zM12 9v5M12 17h.01',
  book: 'M12 6.5C9.5 4.8 6.5 4.5 3.5 5v13.5c3-.5 6-.2 8.5 1.5 2.5-1.7 5.5-2 8.5-1.5V5c-3-.5-6-.2-8.5 1.5zM12 6.5V20',
  scroll: 'M6 4.5h12M6 8.5h12M6 12.5h12M12 16v5M9.2 18.5L12 21.3l2.8-2.8',
  library: 'M5 5h3.5v14.5H5zM10.5 5H14v14.5h-3.5zM16 6.3l2.8-.7 3 13.2-2.8.7z',
  audio: 'M4 10v4M8 6.5v11M12 3.5v17M16 7.5v9M20 10v4',
  chart: 'M5 19.5h14M7.5 16v-4.5M12 16V6.5M16.5 16V9.5',
  columns: 'M4 4.5h6.5v15H4zM13.5 4.5H20v15h-6.5z',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  /** 一列字、两列字、三列字 */
  oneColumn: 'M4 5.5h16M4 12h16M4 18.5h16',
  twoColumns: 'M3 5.5h7M14 5.5h7M3 12h7M14 12h7M3 18.5h7M14 18.5h7',
  threeColumns: 'M2.5 5.5h4M10 5.5h4M17.5 5.5h4M2.5 12h4M10 12h4M17.5 12h4M2.5 18.5h4M10 18.5h4M17.5 18.5h4',
  /** 排列的先后 */
  sort: 'M4 6.5h9M4 11.5h6.5M4 16.5h4M17 5v14M13.5 15.5L17 19l3.5-3.5',
  /** 去原来的地方：回到书里的那一句 */
  goTo: 'M7 17L17 7M8.5 7H17v8.5',
  /** 只看其中一部分：越往下越短 */
  filter: 'M4 7h16M7.5 12h9M10.5 17h3',
  headphones: 'M3 14v-2a9 9 0 0 1 18 0v2M3 14a2 2 0 0 1 2-2h2v8H5a2 2 0 0 1-2-2zM21 14a2 2 0 0 0-2-2h-2v8h2a2 2 0 0 0 2-2z',
  list: 'M5 7h14M5 12h14M5 17h9',
  contents: 'M9 6.5h10.5M9 12h10.5M9 17.5h10.5M4.8 6.5h.01M4.8 12h.01M4.8 17.5h.01',
  copy: 'M9 9h10v10H9zM15 9V5H5v10h4',
  menu: 'M4 7.5h16M4 12h16M4 16.5h10',
  eye: 'M2 12S6 4.5 12 4.5 22 12 22 12 18 19.5 12 19.5 2 12 2 12Zm13.5 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  eyeOff: 'M3 3l18 18M10 4.8q7-1.3 12 7.2l-2.6 3.5M6 6.5Q3.5 9 2 12q7 12.2 16 5.8M9.7 9.7a3.3 3.3 0 0 0 4.6 4.6',
  more: 'M12 5.5h.01M12 12h.01M12 18.5h.01',
  image: 'M6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM5 16l4.2-4.2 3.6 3.6 2-2 4.2 4.2M15.3 8.8h.01',
  scanPhoto: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M6 16l4-4 3 3 2-2 3 3M15.7 8.1a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  photo: 'M5.8 4h12.4A2.8 2.8 0 0 1 21 6.8v10.4a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 17.2V6.8A2.8 2.8 0 0 1 5.8 4zM3.2 16.5l3.6-3.4a1.8 1.8 0 0 1 2.6 0l2.5 2.5 4.1-4.1a1.8 1.8 0 0 1 2.6 0l2.2 2.1M8.8 9.1h.01',
  translate: 'M3 5.5h11M8.5 3v2.5M12 5.5c-1.4 4.8-4.5 8-8.5 9.8M5.8 8.5c1.1 2.7 3 4.8 5.7 6.2M12.5 20.5l4.2-11 4.3 11M13.8 17h5.8',
  shield: 'M12 3L4.5 6v5.5c0 5.1 3.3 8.6 7.5 10 4.2-1.4 7.5-4.9 7.5-10V6L12 3zM9 12l2.2 2.2 4.3-4.5',
  sun: 'M12 8.2a3.8 3.8 0 1 0 0 7.6a3.8 3.8 0 0 0 0-7.6zM12 2.8v1.7M12 19.5v1.7M2.8 12h1.7M19.5 12h1.7M5.5 5.5l1.2 1.2M17.3 17.3l1.2 1.2M5.5 18.5l1.2-1.2M17.3 6.7l1.2-1.2',
  moon: 'M19.5 14.3A7.8 7.8 0 0 1 9.7 4.5a7.8 7.8 0 1 0 9.8 9.8z',
  /** 只表示单句循环。重试用 retry，回到原来的样子用 restore */
  loop: 'M5 11V9.5A2.5 2.5 0 0 1 7.5 7H18l-2.5-2.5M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H6l2.5 2.5',
  retry: 'M19 12a7 7 0 1 1-2.2-5.1L19 9M19 4.5V9h-4.5',
  restore: 'M5 12a7 7 0 1 0 2.2-5.1L5 9M5 4.5V9h4.5',
  clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 7.8V12l2.8 1.9',
  swap: 'M5 8.5h13.5M15 5l3.5 3.5L15 12M19 15.5H5.5M9 12l-3.5 3.5L9 19',
  /** 存成这台设备上的一个文件。从云端下载用 download */
  save: 'M12 4.5v10M7.8 10.6L12 14.8l4.2-4.2M5 16.5v1.8a1.7 1.7 0 0 0 1.7 1.7h10.6a1.7 1.7 0 0 0 1.7-1.7v-1.8',
  /** 跟读：听一句，后面空出一段自己念 */
  gap: 'M4 10v4M7.5 6.5v11M11 9.5v5M15 12h.01M18 12h.01M21 12h.01',
  /** 字号、字体这些排版 */
  letters: 'M3.5 18L8.5 5.5 13.5 18M5.2 14h6.6M20 11.2V18M20 14.6a2.9 3.4 0 1 1-5.8 0 2.9 3.4 0 0 1 5.8 0',
  note: 'M6.5 4.5h11a2 2 0 0 1 2 2v8l-5 5h-8a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM14.5 19.5v-3a2 2 0 0 1 2-2h3M8.5 9h7M8.5 12.5h4',
  edit: 'M5 19l.9-4L15.6 5.3a1.9 1.9 0 0 1 2.7 0l.4.4a1.9 1.9 0 0 1 0 2.7L9 18.1zM14 7l3 3',
  delete: 'M5 7h14M9.5 7V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7M6.8 7l.8 11.5a1.5 1.5 0 0 0 1.5 1.4h5.8a1.5 1.5 0 0 0 1.5-1.4L17.2 7M10.2 11v5M13.8 11v5',
  tag: 'M4.5 5.5a1 1 0 0 1 1-1h6.2a2 2 0 0 1 1.4.6l6.3 6.3a2 2 0 0 1 0 2.8l-5.2 5.2a2 2 0 0 1-2.8 0L5.1 13.1a2 2 0 0 1-.6-1.4zM8.7 8.7h.01',
  check: 'M5.5 12.5l4.3 4.3L18.5 7.5',
  select: 'M8.3 12.2l2.6 2.6 4.8-5.3M12 3.8a8.2 8.2 0 1 0 0 16.4a8.2 8.2 0 0 0 0-16.4z',
  merge: 'M4.5 6H7c1.8 0 2.8.9 3.6 2.6L12 12M4.5 18H7c1.8 0 2.8-.9 3.6-2.6L12 12M12 12h7.5M16 8.5l3.5 3.5-3.5 3.5',
  /** 下载任务的暂停、继续、重试，用云形和播放控制区分。 */
  cloudPause: 'M7 19a5 5 0 0 1-.6-9.95 5.8 5.8 0 0 1 11.3-1A5.5 5.5 0 0 1 17 19H7M10 11v5M14 11v5',
  cloudResume: 'M7 19a5 5 0 0 1-.6-9.95 5.8 5.8 0 0 1 11.3-1A5.5 5.5 0 0 1 17 19H7M10.5 10.5l4.5 3-4.5 3z',
  cloudRetry: 'M6.5 18a4.5 4.5 0 0 1 0-9 5.8 5.8 0 0 1 11.3-1A5.4 5.4 0 0 1 18 18M15 14a3 3 0 1 0 .2 3M15 11v3h-3',
  /** 云：箭头朝下是下载，朝上是上传 */
  download: 'M7.8 17H7a4 4 0 0 1-.5-7.97 5.6 5.6 0 0 1 10.9-1.2A4.65 4.65 0 0 1 17 17h-.8M12 11.5v8M9.2 16.8L12 19.6l2.8-2.8',
  upload: 'M7.8 17H7a4 4 0 0 1-.5-7.97 5.6 5.6 0 0 1 10.9-1.2A4.65 4.65 0 0 1 17 17h-.8M12 19.6v-8M9.2 14.3L12 11.5l2.8 2.8',
  finish: 'M6 20V4.5M6 5.5h11l-2.3 3.7L17 13H6',
  mic: 'M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5',
  spark: 'M11 4.5l1.9 5.1 5.1 1.9-5.1 1.9L11 18.5l-1.9-5.1L4 11.5l5.1-1.9zM18.5 3.8v3.4M16.8 5.5h3.4M18.5 17v3M17 18.5h3',
  key: 'M8 11.8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM10.9 13L19.5 4.5M15.8 8.2l3 3M13.4 10.6l1.8 1.8',
  user: 'M12 4.2a3.9 3.9 0 1 0 0 7.8a3.9 3.9 0 0 0 0-7.8zM4.8 19.8a7.2 7.2 0 0 1 14.4 0',
  install: 'M12 3.8v9.4M8.5 9.8L12 13.3l3.5-3.5M5.5 14.5v3.2a2.3 2.3 0 0 0 2.3 2.3h8.4a2.3 2.3 0 0 0 2.3-2.3v-3.2',
  /** 设置：手机底栏和桌面侧栏共用 gear */
  gear: 'M10.45 5.28L10.78 3.29A8.8 8.8 0 0 1 13.22 3.29L13.55 5.28A6.9 6.9 0 0 1 15.66 6.15L17.3 4.97A8.8 8.8 0 0 1 19.03 6.7L17.85 8.34A6.9 6.9 0 0 1 18.72 10.45L20.71 10.78A8.8 8.8 0 0 1 20.71 13.22L18.72 13.55A6.9 6.9 0 0 1 17.85 15.66L19.03 17.3A8.8 8.8 0 0 1 17.3 19.03L15.66 17.85A6.9 6.9 0 0 1 13.55 18.72L13.22 20.71A8.8 8.8 0 0 1 10.78 20.71L10.45 18.72A6.9 6.9 0 0 1 8.34 17.85L6.7 19.03A8.8 8.8 0 0 1 4.97 17.3L6.15 15.66A6.9 6.9 0 0 1 5.28 13.55L3.29 13.22A8.8 8.8 0 0 1 3.29 10.78L5.28 10.45A6.9 6.9 0 0 1 6.15 8.34L4.97 6.7A8.8 8.8 0 0 1 6.7 4.97L8.34 6.15A6.9 6.9 0 0 1 10.45 5.28zM12 9.4a2.6 2.6 0 1 0 0 5.2a2.6 2.6 0 0 0 0-5.2z',
  settings: 'M4 7.5h7M15.5 7.5H20M4 16.5h4.5M13 16.5h7M13.25 5.25a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 0 0 0-4.5zM10.75 14.25a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 0 0 0-4.5z',
} as const
export type IconName = keyof typeof PATHS
/** 实心时只涂其中一块的 */
const INNER: Partial<Record<IconName, string>> = { ribbon: 'M10.6 3.8v8.4l2.7-2.1 2.7 2.1V3.8z' }

const Root = styled('svg', { shouldForwardProp: (p) => p !== 'filled' && p !== 'bold' })<{ filled?: boolean | undefined; bold?: boolean | undefined }>({
  width: 24,
  height: 24,
  flex: 'none',
  display: 'block',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  variants: [
    { props: { filled: true }, style: { fill: 'currentColor' } },
    { props: { bold: true }, style: { strokeWidth: 2.8 } },
  ],
})
// 两个四边形共用固定画布，快速连点时从当前形状平滑反向。
export const PlaybackGlyph = styled('span')({
  position: 'relative',
  display: 'block',
  width: 24,
  height: 24,
  flex: 'none',
  '&::before, &::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    backgroundColor: 'currentColor',
    '@media (prefers-reduced-motion: no-preference)': { transition: 'clip-path 180ms cubic-bezier(.2,0,0,1)' },
  },
  '&::before': { clipPath: 'polygon(29% 19%, 51% 32%, 51% 68%, 29% 81%)' },
  '&::after': { clipPath: 'polygon(50% 31.4%, 81% 50%, 81% 50%, 50% 68.6%)' },
  '&[data-playing]::before': { clipPath: 'polygon(27% 21%, 44% 21%, 44% 79%, 27% 79%)' },
  '&[data-playing]::after': { clipPath: 'polygon(56% 21%, 73% 21%, 73% 79%, 56% 79%)' },
})
const SOLID: IconName[] = ['play', 'pause', 'previous', 'next']

export interface IconProps {
  name: IconName
  size?: number
  /** 收藏了的、夹了书签的是实心的 */
  filled?: boolean
  className?: string
}
export function Icon({ name, size, filled = SOLID.includes(name), className }: IconProps) {
  const inner = INNER[name]
  return (
    <Root viewBox="0 0 24 24" aria-hidden="true" className={className} filled={filled && !inner} bold={name === 'more'} {...(size ? { style: { width: size, height: size } } : {})}>
      <path d={PATHS[name]} />
      {filled && inner && <path d={inner} fill="currentColor" />}
    </Root>
  )
}
