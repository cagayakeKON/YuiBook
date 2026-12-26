import { styled } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, joinTitle } from '../../data/index.ts'
import { FOOT, PLAYER, type ReaderLayout } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, fonts, lineClamp, radius, role, SAFE_BOTTOM, shapeMask, typeSize } from '../../theme/index.ts'
import { Cover, faceStyle } from '../../ui/index.ts'

const TEXT_SHADOW = '0 2px 18px #0008'
const Root = styled('div')({
  position: 'absolute',
  left: 12,
  top: 12,
  width: 'calc(var(--plate) - 24px)',
  height: 'calc(100% - 24px)',
  overflow: 'hidden',
  containerType: 'size',
  '--author': '146px',
  borderRadius: radius.outer,
  background: `78% 50%/cover no-repeat ${role('surface-container-high')}`,
  color: '#fff',
  // 只给正在打开的扉页命名，合上后还没拆完的那一本不参与。
  'html[data-opening] &[data-shown]:not([data-closed] *)': { viewTransitionName: 'book' },
  '&::after': { content: '""', position: 'absolute', inset: 0, background: 'linear-gradient(90deg,#0006,transparent 45%)' },
  '& > h1, & > p': { position: 'absolute', zIndex: 1, margin: 0 },
  '& > h1': { left: '9%', top: 'max(74px,13%)', right: '9%', fontWeight: 600, fontSize: 'clamp(30px,min(13cqw,8cqh),80px)', lineHeight: 1.15, letterSpacing: '.08em', textShadow: TEXT_SHADOW, maxHeight: 'calc(100% - max(74px,13%) - var(--author) - 74px)', overflowWrap: 'anywhere' },
  '&[data-long] > h1': { fontSize: 'clamp(20px,min(9cqw,5cqh),48px)' },
  // WebKit 的 -webkit-box 与竖排组合会把字侧翻。短标题直接从右往左排，宽度最多五列。
  '&[data-vertical] > h1': { display: 'block', left: 'auto', writingMode: 'vertical-rl', textOrientation: 'upright', maxWidth: 'min(82%,5.75em)', overflow: 'hidden', fontFamily: fonts.mincho },
  '&:not([data-vertical]) > h1': { lineHeight: 1.2, letterSpacing: '-.01em', textWrap: 'balance', ...lineClamp(5) },
  '&:not([data-vertical]):not([data-long]) > h1': { fontSize: 'clamp(24px,min(6.4cqh,11.2cqw),60px)' },
  '& > p': { right: '7%', left: '9%', textAlign: 'end', bottom: 'var(--author)', fontWeight: 500, fontSize: 'clamp(15px,2.2cqh,20px)', lineHeight: 1.5, letterSpacing: '.06em', textShadow: '0 1px 10px #000b', overflowWrap: 'anywhere', ...lineClamp(2) },
  '&:not([data-vertical]) > p': { letterSpacing: 0 },
  '&[data-two]': { width: 'calc(var(--plate) - 12px)' },
  // 竖屏：下面留出播放条
  '&[data-tall], &[data-scroll]': { left: 8, top: 8, width: 'calc(var(--plate) - 16px)', height: `max(310px,calc(100svh - ${PLAYER + FOOT + 8}px - ${SAFE_BOTTOM}))`, '--author': '64px' },
  '&[data-scroll]': { position: 'relative', left: 0, top: 0, margin: '8px 8px 0' },
  // 用户的封面整张放在中间，不裁，也不被书眉的按钮压住。上面通常已经印着书名，字只留给读屏
  '&[data-image]': {
    display: 'grid',
    placeItems: 'center',
    padding: `64px 32px ${PLAYER + FOOT + 12}px`,
    background: role('hero'),
    '&::after': { display: 'none' },
    '& > h1, & > p': { opacity: 0 },
  },
  '&[data-image][data-tall], &[data-image][data-scroll]': { padding: '72px 24px 58px' },
  // 没有画的书：大形状加书名
  '&[data-plain]': {
    background: role('hero'),
    color: role('on-hero'),
    '&::after': { display: 'none' },
    '&::before': { content: '""', position: 'absolute', width: 'min(40%,30cqh)', aspectRatio: '1', right: '9%', bottom: 'calc(var(--author) + 62px)', background: role('accent'), ...shapeMask('inherit') },
    '&[data-long]::before': { width: 'min(20%,14cqh)', opacity: 0.28 },
    '& > h1, & > p': { textShadow: 'none' },
    '& > h1': { writingMode: 'horizontal-tb', right: '9%', letterSpacing: 0, overflowWrap: 'anywhere' },
  },
  '@media (max-height:499px)': { '--author': '86px', '& > h1': { fontSize: typeSize.headingLarge, top: 62 }, '& > p': { ...lineClamp(1) } },
})
/** 往下滚到后面、扉页不画了时，照它的高度留着空，正文离开头的距离不变 */
export const PlateRoom = styled('div')({ height: `calc(8px + max(310px,calc(100svh - ${PLAYER + FOOT + 8}px - ${SAFE_BOTTOM})))` })
const Guide = styled('span')({
  position: 'absolute',
  zIndex: 1,
  left: '50%',
  transform: 'translateX(-50%)',
  bottom: 'calc(var(--author) - 46px)',
  padding: '6px 14px',
  borderRadius: corner.pill,
  color: '#fff',
  background: '#000000a8',
  fontFamily: fonts.ui,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
  '[data-plain] > &, [data-image] > &': { color: role('on-hero'), background: role('hero-2') },
})

/** 扉页：这本书的画，书名和作者 */
export function Plate({ book, layout, guide = false, shown, page = 0 }: { book: Book; layout: ReaderLayout; guide?: boolean; shown: boolean /** 在第几页。从中间排起的一章，它在负的页上 */; page?: number }) {
  const { t, i18n } = useTranslation('reader')
  const face = faceOf(book)
  const title = book.section || book.title
  const author = joinTitle(book.section && book.title, book.author)
  const vertical = book.lang.verticalTitle && title.length <= 8 && face.cover !== 'title'
  return (
    <Root
      lang={book.lang.code}
      title={joinTitle(title, author)}
      data-testid={ids.reader.plate}
      data-shown={shown ? '' : undefined}
      data-two={layout.two ? '' : undefined}
      data-tall={layout.side ? undefined : ''}
      data-scroll={layout.paged ? undefined : ''}
      data-plain={face.cover === 'title' ? '' : undefined}
      data-image={face.cover === 'image' ? '' : undefined}
      data-vertical={vertical ? '' : undefined}
      data-long={title.length > (book.lang.verticalTitle ? 5 : 30) ? '' : undefined}
      style={{ ...faceStyle(face), ...(page ? { marginLeft: page * layout.width } : {}), fontFamily: bookFont(book.lang), ...(face.cover === 'art' ? { backgroundImage: `url("${face.image}")` } : {}) } as CSSProperties}
    >
      {face.cover === 'image' && <Cover face={face} style={{ width: 'min(100cqw,calc(100cqh*2/3))' }} />}
      <h1 data-testid={ids.reader.plateTitle}>{title}</h1>
      <p>{author}</p>
      {guide && <Guide lang={i18n.language}>{t(layout.paged ? 'pageTip' : 'scrollTip')}</Guide>}
    </Root>
  )
}
