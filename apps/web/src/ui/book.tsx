import { styled } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { bookFont, elevation, fonts, radius, role, shapeMask } from '../theme/index.ts'
import { type BookFace, cropAt, faceStyle, focusStyle, initial } from './face.ts'

/* ---------- 印记：这本书的形状，里面是它的画最有代表性的一块。只用来说明“出自哪本书” ---------- */
const SealRoot = styled('i')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: 'none',
  aspectRatio: '1',
  containerType: 'inline-size',
  background: `center/cover no-repeat ${role('hero')}`,
  color: role('accent'),
  ...shapeMask('inherit'),
  // 书名首字只是装饰，避免与旁边真正的书名连成重复文本。
  '&&[data-volume] > b': { fontSize: '42cqw', display: 'flex', alignItems: 'center', gap: '1cqw' },
  '& sub': { font: '600 33cqw/1 system-ui', transform: 'translateY(14%)' },
  '&&[data-volume="long"] > b': { flexDirection: 'column', alignItems: 'center', fontSize: '37cqw' },
  '&[data-volume="long"] sub': { fontSize: '27cqw', transform: 'none' },
  '& > b::before': { content: 'attr(data-initial)' },
  // 印记常常放在一行字里，不跟着那一行的粗体走
  '&& > b': { flex: 'none', overflow: 'visible', font: `600 50cqw/1 ${fonts.mincho}`, letterSpacing: 0, color: 'inherit' },
})
export function Seal({ face, volume, size = 28, reach = 1, className }: { face: BookFace; volume?: string; size?: number | string; reach?: number; className?: string }) {
  // 用户的封面是竖的，裁成这么小一块看不出是哪本，也用书名的第一个字
  const plain = !!volume || face.cover !== 'art'
  return (
    <SealRoot data-volume={volume ? (volume.length > 1 ? 'long' : 'single') : undefined} aria-hidden="true" data-seal={plain ? '' : undefined} className={className} style={{ ...faceStyle(face), width: size, ...(plain ? {} : focusStyle(face, 1.6, reach)) }}>
      {plain && <b data-initial={initial(face.title)}>{volume && <sub>{volume}</sub>}</b>}
    </SealRoot>
  )
}

/* ---------- 句子条：一段就是一句话，长短按字数。读过的填满，at 是停下来的地方，marks 是收藏过或出现过的句子 ---------- */
const StripRoot = styled('div', { shouldForwardProp: (p) => p !== 'look' })<{ look: 'full' | 'thin' | 'places' }>({
  '--strip-done': role('primary'),
  '--strip-rest': role('outline-variant'),
  '--tall': '14px',
  '--low': '6px',
  display: 'flex',
  gap: 3,
  height: 'var(--tall)',
  alignItems: 'center',
  '& > i': { flex: '1 1 0', height: 'var(--low)', borderRadius: 2, background: 'var(--strip-rest)', position: 'relative' },
  '& > i:first-of-type': { borderRadius: '3px 2px 2px 3px' },
  '& > i:last-of-type': { borderRadius: '2px 3px 3px 2px' },
  '& > i[data-at=done]': { background: 'var(--strip-done)' },
  '& > i[data-at=here]': { background: role('accent'), height: 'var(--tall)', borderRadius: 3 },
  '& > i[data-mark]::after': { content: '""', position: 'absolute', left: '50%', top: -7, width: 4, height: 4, marginLeft: -2, borderRadius: 2, background: role('primary') },
  '& > i[data-mark][data-at=here]::after': { top: -6 },
  variants: [
    { props: { look: 'thin' }, style: { gap: 2, '--tall': '10px', '--low': '4px' } },
    { props: { look: 'places' }, style: { '& > i[data-mark]': { background: role('primary'), height: 'var(--tall)', borderRadius: 3 }, '& > i[data-mark]::after': { display: 'none' } } },
  ],
})
const StripBar = styled('div', { shouldForwardProp: (p) => p !== 'look' })<{ look: 'full' | 'thin' | 'places' }>({
  height: 6,
  borderRadius: 3,
  background: role('outline-variant'),
  position: 'relative',
  '& > i': { display: 'block', height: '100%', borderRadius: 3, background: role('primary') },
  '& > u': { position: 'absolute', top: -3, bottom: -3, width: 6, marginLeft: -3, borderRadius: 3, background: role('accent') },
  '& > u[data-saved]': { top: -7, bottom: 'auto', width: 4, height: 4, marginLeft: -2, background: role('primary') },
  variants: [{ props: { look: 'thin' }, style: { height: 4 } }],
})
/** 句子太多时一段一段看不清，改成一整条 */
const MAX_SEGMENTS = 90
export interface StripProps {
  lengths: number[]
  /** 停在第几句，-1 是还没开始 */
  at: number
  marks?: ReadonlySet<number>
  look?: 'full' | 'thin' | 'places'
  className?: string
}
export function Strip({ lengths, at, marks, look = 'full', className }: StripProps) {
  if (lengths.length > MAX_SEGMENTS)
    return (
      <StripBar look={look} aria-hidden="true" className={className}>
        <i style={{ width: `${((at + 1) / lengths.length) * 100}%` }} />
        {[...(marks ?? [])].map((i) => (
          <u key={i} data-saved={look === 'places' ? undefined : ''} style={{ left: `${((i + 0.5) / lengths.length) * 100}%` }} />
        ))}
      </StripBar>
    )
  return (
    <StripRoot look={look} aria-hidden="true" className={className} style={{ columnGap: `clamp(0px,calc(100% / ${Math.max(1, lengths.length)} - 1.5px),${look === 'thin' ? 2 : 3}px)` }}>
      {lengths.map((n, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: 第几段就是第几句
          key={i}
          data-at={i < at ? 'done' : i === at ? 'here' : undefined}
          data-mark={marks?.has(i) || undefined}
          style={{ flexGrow: Math.max(4, Math.round(n)) }}
        />
      ))}
    </StripRoot>
  )
}

/* ---------- 封面：有画就用画，没有就用书名和形状做一个 ---------- */
const CoverRoot = styled('span')({
  position: 'relative',
  display: 'block',
  flex: 'none',
  width: '100%',
  aspectRatio: '2/3',
  borderRadius: radius.book,
  overflow: 'hidden',
  containerType: 'inline-size',
  background: `78% 50%/cover no-repeat ${role('surface-container-high')}`,
  color: '#fff',
  textAlign: 'left',
  boxShadow: elevation.book,
  transition: 'box-shadow .3s',
  '&::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    borderRadius: 'inherit',
    background: 'linear-gradient(90deg,#fff3 0 1px,#0003 1.5% 2.5%,#fff2 4%,transparent 7%)',
    boxShadow: 'inset 0 0 0 1px #ffffff14',
  },
  '& > img': { width: '100%', height: '100%', objectFit: 'contain', display: 'block' },
  // 书名：能竖排的竖排
  '& > b': { position: 'absolute', left: '10%', textShadow: '0 1px 10px #0007', overflow: 'hidden', fontWeight: 600 },
  '&[data-title=vertical] > b': {
    top: '6.5%',
    writingMode: 'vertical-rl',
    fontSize: 'max(6.4cqw,min(16cqw,calc(78cqw/var(--len))))',
    lineHeight: 1.05,
    letterSpacing: '.06em',
    maxHeight: '82%',
    maxWidth: '80%',
  },
  '&[data-title=bottom] > b': { bottom: '11%', right: '6%', fontSize: '11.5cqw', lineHeight: 1.05, letterSpacing: '.02em', whiteSpace: 'nowrap' },
  '&[data-title=level] > b': { right: '8%', top: '11.5%', fontSize: 'min(11.2cqw,calc(292cqw/var(--len)))', lineHeight: 1.1, letterSpacing: '-.012em', textWrap: 'balance' },
  '& > i': { position: 'absolute', maxWidth: '82%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', right: '8%', bottom: '4.5%', fontSize: 'max(11px,6cqw)', lineHeight: 1.3, fontWeight: 500, letterSpacing: '.08em', textShadow: '0 1px 6px #000b', opacity: 0.92 },
  '&[data-title=bottom] > i': { left: '10%', right: 'auto' },
  '&[data-title=level] > i': { left: '10%', right: '8%', top: '5.5%', bottom: 'auto', letterSpacing: 0, fontSize: 'max(11px,6.2cqw)' },
  '&[data-title=plain]': {
    background: role('hero'),
    color: role('on-hero'),
    '&::before': { content: '""', position: 'absolute', width: '48%', aspectRatio: '1', right: '8%', bottom: '15%', background: role('accent'), ...shapeMask('inherit') },
    '& > b': {
      right: '8.5%',
      top: '8%',
      fontSize: 'clamp(9.5cqw,calc(116cqw/var(--len)),20cqw)',
      maxHeight: '44%',
      lineHeight: 1.3,
      textShadow: 'none',
      display: '-webkit-box',
      WebkitBoxOrient: 'vertical',
      overflowWrap: 'anywhere',
      WebkitLineClamp: 4,
    },
  },
})
export const uprightDigits = (title: string) => title.replace(/[0-9]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) + 0xfee0))

export const titleLength = (face: Pick<BookFace, 'title'>): number => Math.max(3, face.title.length)
/** 用户的图片上通常已经印着书名，不再叠一层（none） */
export const titleStyle = (face: BookFace): 'plain' | 'none' | 'bottom' | 'vertical' | 'level' => (face.cover === 'title' ? 'plain' : face.cover === 'image' ? 'none' : face.look.title === 'bottom' ? 'bottom' : face.lang.verticalTitle ? 'vertical' : 'level')

/** morph 是哪一本书：打开它时，这张封面长成扉页 */
export function Cover({ face, className, style, morph }: { face: BookFace; className?: string; style?: CSSProperties; morph?: string }) {
  return (
    <CoverRoot
      aria-hidden="true"
      data-morph={morph}
      lang={face.lang.code}
      className={className}
      data-title={titleStyle(face)}
      style={{ ...faceStyle(face), '--len': titleLength(face), fontFamily: bookFont(face.lang), ...(face.cover === 'art' ? { backgroundImage: `url("${face.image}")` } : {}), ...style } as CSSProperties}
    >
      {face.cover === 'image' && <img src={face.image} alt="" />}
      {face.cover !== 'image' && <b>{titleStyle(face) === 'vertical' ? uprightDigits(face.title) : face.title}</b>}
      {face.cover === 'art' && <i>{face.author}</i>}
    </CoverRoot>
  )
}

/* ---------- 摊开的书的左页，和阅读时的扉页用同一张画 ---------- */
export const artStyle = (face: BookFace): CSSProperties => (face.cover === 'art' ? { backgroundImage: `url("${face.image}")`, backgroundPosition: cropAt(face) } : {})

/* ---------- 名字：i 上面的点是现在这本书的形状 ---------- */
const Name = styled('span')({
  fontFamily: fonts.literata,
  fontWeight: 600,
  fontSize: 22,
  lineHeight: '32px',
  letterSpacing: '-.02em',
  color: role('on-surface'),
  '& > i': { position: 'relative' },
  '& > i::before': { content: '""', position: 'absolute', left: '50%', top: '.2em', width: '.34em', height: '.34em', marginLeft: '-.17em', background: role('accent'), ...shapeMask('inherit') },
})
export function Wordmark({ className }: { className?: string }) {
  return (
    <Name role="img" aria-label="YuiBook" className={className}>
      Yu<i>ı</i>Book
    </Name>
  )
}

/* ---------- 竖排的正文，当背景用 ---------- */
export const Backdrop = styled('div')({
  position: 'absolute',
  zIndex: -1,
  writingMode: 'vertical-rl',
  fontWeight: 500,
  fontSize: 20,
  lineHeight: 2.1,
  letterSpacing: '.1em',
  color: `color-mix(in srgb, ${role('on-hero')} 44%, ${role('hero')})`,
  overflow: 'hidden',
  '& mark': { color: role('accent'), background: 'none' },
})
