import { styled } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { type Book, faceOf, joinTitle } from '../../data/index.ts'
import { FOOT, PLAYER, type ReaderLayout } from '../../engine/layout.ts'
import { ids } from '../../testids.ts'
import { bookFont, fonts, radius, role, SAFE_BOTTOM, shapeMask, typeSize } from '../../theme/index.ts'
import { Cover } from '../../ui/index.ts'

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
  // 用户的封面整张放在中间，不裁，也不被书眉的按钮压住。上面通常已经印着书名，字只留给读屏
  '&[data-image]': {
    display: 'grid',
    placeItems: 'center',
    containerType: 'size',
    padding: `64px 32px ${PLAYER + FOOT + 12}px`,
    background: role('hero'),
    '&::after': { display: 'none' },
    '& > h1, & > p': { opacity: 0 },
  },
  '&[data-image][data-tall], &[data-image][data-scroll]': { padding: '72px 32px 48px' },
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
      style={{ fontFamily: bookFont(book.lang), ...(face.cover === 'art' ? { backgroundImage: `url("${face.image}")` } : {}) } as CSSProperties}
    >
      {face.cover === 'image' && <Cover face={face} style={{ width: 'min(100cqw,calc(100cqh*2/3))' }} />}
      <h1>{title}</h1>
      <p>{joinTitle(book.section && book.title, book.author)}</p>
    </Root>
  )
}
