import { styled } from '@mui/material/styles'
import { hash } from '@yuibook/shared'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, percentOf, positionOf, useDataShallow } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, radius, role, typeSize } from '../../theme/index.ts'
import { type BookFace, faceStyle, holdable, Pressable, Seal, useLongPress } from '../../ui/index.ts'
import { bookActions } from './actions.ts'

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
  background: `66% 50%/auto 112% no-repeat ${role('hero')}`,
  color: '#fff',
  transition: 'translate .3s cubic-bezier(.2,0,0,1)',
  animation: 'rise .6s cubic-bezier(.2,0,0,1) both',
  animationDelay: 'calc(var(--order)*55ms + 140ms)',
  '[data-shelf-swapped] &': { animation: 'none' },
  'html[data-swap] &': { viewTransitionName: 'var(--swap-name, none)' },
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
  // 书脊够宽时横着写。字的大小跟着书脊走，十个字母的词也放得下一行，不从中间断开
  '@container (min-width: 100px)': {
    '&&[data-level] > b': { fontSize: '13.6cqi', lineHeight: 1.3, writingMode: 'horizontal-tb', inset: '16px 8px auto', whiteSpace: 'normal', textWrap: 'balance', textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere', maxWidth: 'calc(100% - 16px)' },
  },
  '& > i': { position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)' },
  '&[data-level] > b': { bottom: 36, fontSize: typeSize.caption, lineHeight: '17px', letterSpacing: 0, textOrientation: 'sideways' },
  '& > small': { display: 'none' },
  '&[data-plain]': { background: role('hero'), color: role('on-hero'), '&::before': { background: 'linear-gradient(90deg,#fff2 0 1px,#0002 2px 4px,transparent 10px)' } },
  '@media (hover: hover)': { '&:hover': { translate: '0 -8px' } },
  '&:active': { translate: '0 -3px' },
  [theme.containerQueries('page').up(620)]: { '& > b': { fontSize: typeSize.bodyLarge, lineHeight: '20px' }, '&[data-level] > b': { fontSize: typeSize.body, lineHeight: '19px' } },
  [theme.containerQueries('page').up(940)]: {
    flex: 'none',
    width: 'clamp(56px,5.6cqi,104px)',
    height: 'calc(100% - var(--short)*12px)',
    borderRadius: corner.chip,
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

/** 立在旁边的书脊。点一本，它就摊开 */
export function Spines({ books, onPick, swapName }: { books: Book[]; onPick(book: Book): void; swapName(id: string): string | undefined }) {
  const { t } = useTranslation('shelf')
  const at = useDataShallow((s) => books.map((b) => positionOf(s, b)))
  const hold = useLongPress()
  return (
    <SpineRow role="group" aria-label={t('others')}>
      {books.map((b, n) => {
        const face = faceOf(b)
        const position = at[n] ?? -1
        const percent = percentOf(b, position)
        return (
          <Spine
            key={b.id}
            data-testid={ids.shelf.spine}
            data-id={b.id}
            data-level={b.lang.verticalTitle ? undefined : ''}
            data-plain={face.cover === 'title' ? '' : undefined}
            title={b.title}
            aria-label={position < 0 ? t('spine', { title: b.title }) : t('spineAt', { title: b.title, percent })}
            style={{ ...spineArt(face), '--order': n, '--swap-name': swapName(b.id), '--short': hash(b.title) % 4 } as CSSProperties}
            onClick={() => onPick(b)}
            {...hold(bookActions.at(b.id))}
          >
            <b lang={b.lang.code} style={{ fontFamily: bookFont(b.lang) }}>
              {b.title}
            </b>
            {!b.lang.verticalTitle && <Seal face={face} size={22} />}
            {position >= 0 && <small aria-hidden="true">{percent}%</small>}
          </Spine>
        )
      })}
    </SpineRow>
  )
}
