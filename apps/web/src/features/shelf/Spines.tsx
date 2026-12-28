import { styled } from '@mui/material/styles'
import { hash } from '@yuibook/shared'
import { type CSSProperties, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, bookVolume, faceOf, percentOf, positionOf, spineTitle, useData, volumeTitle } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, radius, role, typeSize } from '../../theme/index.ts'
import { type BookFace, faceStyle, holdable, Pressable, Seal, uprightDigits, useLongPress } from '../../ui/index.ts'
import { bookActions } from './actions.ts'
import { BookHint } from './BookHint.tsx'

/** 立着书脊的一排 */
export const SpineRow = styled('div')(({ theme }) => ({
  display: 'flex',
  gap: 6,
  // 360 到 379 宽扣掉左右边距，一排放得下六个 44px 的书脊，第七个不放
  '@media (max-width:379px)': { '& > button:nth-of-type(n+7)': { display: 'none' } },
  minWidth: 0,
  overflowX: 'auto',
  paddingTop: 8,
  scrollbarWidth: 'thin',
  alignItems: 'flex-end',
  height: 156,
  [theme.containerQueries('page').up(620)]: { height: 180, gap: 8 },
  [theme.containerQueries('page').up(940)]: { height: 'var(--book-height)' },
}))
const Spine = styled(Pressable)(({ theme }) => ({
  ...holdable,
  position: 'relative',
  flex: '1 1 0',
  minWidth: 44,
  containerType: 'inline-size',
  height: 'calc(100% - var(--short)*7px)',
  borderRadius: radius.small,
  overflow: 'hidden',
  animation: 'rise .6s cubic-bezier(.2,0,0,1) both',
  animationDelay: 'calc(var(--order)*55ms + 140ms)',
  '[data-shelf-swapped] &': { animation: 'none' },
  '@media (hover: hover)': { transition: 'translate .3s cubic-bezier(.2,0,0,1)', '&:hover': { translate: '0 -8px' }, '&:active': { translate: '0 -3px' } },
  [theme.containerQueries('page').up(940)]: {
    flex: 'none',
    width: 'clamp(56px,5.6cqi,104px)',
    height: 'calc(100% - var(--short)*12px)',
    borderRadius: corner.chip,
  },
}))
const SpinePicture = styled('span')(({ theme }) => ({
  position: 'absolute',
  inset: 0,
  isolation: 'isolate',
  pointerEvents: 'none',
  background: `66% 50%/auto 112% no-repeat ${role('hero')}`,
  color: '#fff',
  '&::before': {
    content: '""',
    position: 'absolute',
    inset: 0,
    background: 'linear-gradient(90deg,#ffffff2b 0 1px,#0002 2px 4px,transparent 10px calc(100% - 8px),#0003),linear-gradient(#0008,#0003 60%,#0002)',
  },
  '& > b': {
    position: 'absolute',
    inset: '14px 0 10px',
    margin: 'auto',
    width: 'fit-content',
    writingMode: 'vertical-rl',
    fontWeight: 600,
    fontSize: typeSize.bodySmall,
    lineHeight: '18px',
    letterSpacing: '.08em',
    textShadow: '0 1px 8px #000a',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  },
  '& > strong': { position: 'absolute', top: 6, left: '50%', transform: 'translateX(-50%)', minWidth: 22, borderBottom: '1px solid currentColor', font: `600 ${typeSize.subtitle}px/24px Georgia, serif`, textShadow: '0 1px 5px #000a', textAlign: 'center' },
  '&&& > strong + b': { top: 36 },
  // 书脊够宽时横着写。字的大小跟着书脊走，十个字母的词也放得下一行，不从中间断开
  '@container (min-width: 100px)': {
    '&&[data-level] > b': { fontSize: '13.6cqi', lineHeight: 1.3, writingMode: 'horizontal-tb', inset: '16px 8px auto', whiteSpace: 'normal', textWrap: 'balance', textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere', maxWidth: 'calc(100% - 16px)' },
  },
  '& > i': { position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)' },
  '&[data-level] > b': { bottom: 36, fontSize: typeSize.caption, lineHeight: '17px', letterSpacing: 0, textOrientation: 'sideways' },
  '& > small': { display: 'none' },
  '&[data-plain]': { background: role('hero'), color: role('on-hero'), '&::before': { background: 'linear-gradient(90deg,#fff2 0 1px,#0002 2px 4px,transparent 10px)' } },
  [theme.containerQueries('page').up(620)]: { '& > b': { fontSize: typeSize.bodyLarge, lineHeight: '20px' }, '&[data-level] > b': { fontSize: typeSize.body, lineHeight: '19px' } },
  [theme.containerQueries('page').up(940)]: {
    '& > strong': { top: 10, minWidth: 26, fontSize: typeSize.pageTitle, lineHeight: '39px' },
    '&&& > strong + b': { top: 62 },
    '& > b': { inset: '24px 0 52px', fontSize: 'clamp(18px,1.7cqi,26px)', lineHeight: 1.2 },
    '&[data-level] > b': { fontSize: 'clamp(17px,1.5cqi,23px)', lineHeight: 1.2 },
    '& > small': {
      display: 'block',
      position: 'absolute',
      zIndex: 1,
      inset: 'auto 0 16px',
      textAlign: 'center',
      fontFamily: theme.typography.fontFamily,
      fontSize: typeSize.caption,
      lineHeight: '20px',
      fontWeight: 500,
      fontVariantNumeric: 'tabular-nums',
      textShadow: '0 1px 6px #000c',
    },
    '&:has(small) > i': { display: 'none' },
    '&:has(small) > b': { bottom: 52 },
    '&:not([data-plain]):has(small)::after': { content: '""', position: 'absolute', inset: 'auto 0 0', height: 84, background: 'linear-gradient(transparent,#0009)' },
  },
}))
const spineArt = (face: BookFace): CSSProperties => (face.cover === 'title' ? faceStyle(face) : { backgroundImage: `url("${face.image}")`, ...(face.cover === 'art' && face.look.focus ? { backgroundPosition: `${face.look.focus[0] * 100}% 50%` } : {}) })

function SpineFace({ book, previous }: { book: Book; previous?: boolean }) {
  const face = faceOf(book)
  const volume = bookVolume(book)
  const title = spineTitle(book.title, volume)
  const at = useData((s) => positionOf(s, book))
  return (
    <SpinePicture aria-hidden="true" data-previous-face={previous ? 'spine' : undefined} data-level={book.lang.verticalTitle ? undefined : ''} data-plain={face.cover === 'title' ? '' : undefined} style={spineArt(face)}>
      {volume && <strong style={volume.length > 2 ? { fontSize: `min(${typeSize.body}px, 19cqi)` } : undefined}>{volume}</strong>}
      <b lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }}>
        {book.lang.verticalTitle ? uprightDigits(title) : title}
      </b>
      {!book.lang.verticalTitle && <Seal face={face} size={22} />}
      {at >= 0 && <small>{percentOf(book, at)}%</small>}
    </SpinePicture>
  )
}

function SpineSlot({ book, n, onPick, previous }: { book: Book; n: number; onPick(book: Book): void; previous: Book | undefined }) {
  const { t } = useTranslation('shelf')
  const hold = useLongPress()
  const at = useData((s) => positionOf(s, book))
  // 高度跟着位置，换一本书不会挪动书脊上沿和手指下面的按钮。
  const volume = bookVolume(book)
  const title = volumeTitle(book, volume)
  const [short] = useState(() => hash(book.title) % 4)
  return (
    <BookHint book={book} placement="left">
      <Spine data-testid={ids.shelf.spine} data-id={book.id} aria-label={at < 0 ? t('spine', { title }) : t('spineAt', { title, percent: percentOf(book, at) })} style={{ '--order': n, '--short': short } as CSSProperties} onClick={() => onPick(book)} {...hold(bookActions.at(book.id))}>
        <SpineFace key={book.id} book={book} />
        {previous && <SpineFace key={previous.id} book={previous} previous />}
      </Spine>
    </BookHint>
  )
}

/** 立在旁边的书脊。点一本，它就摊开 */
export function Spines({ books, onPick, replaced, picked }: { books: Book[]; onPick(book: Book): void; replaced: string | undefined; picked: Book }) {
  const { t } = useTranslation('shelf')
  return (
    <SpineRow role="group" aria-label={t('others')}>
      {books.map((book, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 保持书脊位置和键盘焦点，只交换里面的画
        <SpineSlot key={n} book={book} n={n} onPick={onPick} previous={book.id === replaced ? picked : undefined} />
      ))}
    </SpineRow>
  )
}
