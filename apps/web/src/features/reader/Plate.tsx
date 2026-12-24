import { styled } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { type Book, faceOf, joinTitle } from '../../data/index.ts'
import { FOOT, PLAYER, type ReaderLayout } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { bookFont, fonts, radius, role, SAFE_BOTTOM, shapeMask, typeSize } from '../../theme/index.ts'

const TEXT_SHADOW = '0 2px 18px #0008'
const Root = styled('div')({
  position: 'absolute',
  left: 12,
  top: 12,
  width: 'calc(var(--plate) - 24px)',
  height: 'calc(100% - 24px)',
  overflow: 'hidden',
  borderRadius: radius.outer,
  background: `78% 50%/cover no-repeat ${role('surface-container-high')}`,
  color: '#fff',
  viewTransitionName: 'book',
  '&::after': { content: '""', position: 'absolute', inset: 0, background: 'linear-gradient(90deg,#0006,transparent 45%)' },
  '& > h1, & > p': { position: 'absolute', zIndex: 1, margin: 0 },
  '& > h1': { left: '9%', top: '13%', fontWeight: 600, fontSize: 'clamp(40px,8vh,80px)', lineHeight: 1.15, letterSpacing: '.08em', textShadow: TEXT_SHADOW },
  '&[data-long] > h1': { fontSize: 'clamp(32px,6.4vh,60px)' },
  '&[data-vertical] > h1': { writingMode: 'vertical-rl', fontFamily: fonts.mincho },
  '&:not([data-vertical]) > h1': { right: '9%', fontSize: 'clamp(30px,min(6.4vh,11.2vw),60px)', lineHeight: 1.12, letterSpacing: '-.01em', textWrap: 'balance' },
  '& > p': { right: '7%', bottom: 'max(9%,112px)', fontWeight: 500, fontSize: 'clamp(16px,2.2vh,20px)', lineHeight: 1.6, letterSpacing: '.06em', textShadow: '0 1px 10px #000b' },
  '&:not([data-vertical]) > p': { letterSpacing: 0 },
  '&[data-two]': { width: 'calc(var(--plate) - 12px)' },
  // 竖屏：下面留出播放条
  '&[data-tall], &[data-scroll]': { left: 8, top: 8, width: 'calc(var(--plate) - 16px)', height: `calc(100svh - ${PLAYER + FOOT + 8}px - ${SAFE_BOTTOM})`, '& > p': { bottom: 'max(7%,28px)' } },
  '&[data-scroll]': { position: 'relative', left: 0, top: 0, margin: '8px 8px 0' },
  // 用户的图片上通常已经印着书名，只留给读屏
  '&[data-image]': { backgroundPosition: '50% 30%', '&::after': { display: 'none' }, '& > h1, & > p': { opacity: 0 } },
  // 横屏往下滚时扉页是横的，封面是竖的，铺满会又大又糊，所以整张放在中间
  '&[data-image][data-scroll]:not([data-tall])': { backgroundSize: 'auto calc(100% - 48px)', backgroundPosition: '50% 50%' },
  // 没有画的书：大形状加书名
  '&[data-plain]': {
    background: role('hero'),
    color: role('on-hero'),
    '&::after': { display: 'none' },
    '&::before': { content: '""', position: 'absolute', width: 'min(64%,54vh)', aspectRatio: '1', right: '9%', bottom: '18%', background: role('accent'), ...shapeMask('inherit') },
    '& > h1, & > p': { textShadow: 'none' },
    '& > h1': { writingMode: 'horizontal-tb', right: '9%', letterSpacing: 0, overflowWrap: 'anywhere' },
  },
  '@media (max-height:499px)': { '& > h1': { fontSize: typeSize.display } },
})

/** 扉页：这本书的画，书名和作者 */
export function Plate({ book, layout }: { book: Book; layout: ReaderLayout }) {
  const face = faceOf(book)
  const title = book.section || book.title
  return (
    <Root
      lang={book.lang.code}
      data-testid={ids.reader.plate}
      data-two={layout.two ? '' : undefined}
      data-tall={layout.side ? undefined : ''}
      data-scroll={layout.paged ? undefined : ''}
      data-plain={face.cover === 'title' ? '' : undefined}
      data-image={face.cover === 'image' ? '' : undefined}
      data-vertical={book.lang.verticalTitle ? '' : undefined}
      data-long={title.length > 5 ? '' : undefined}
      style={{ fontFamily: bookFont(book.lang), ...(face.cover === 'title' ? {} : { backgroundImage: `url("${face.image}")` }) } as CSSProperties}
    >
      <h1>{title}</h1>
      <p>{joinTitle(book.section && book.title, book.author)}</p>
    </Root>
  )
}
