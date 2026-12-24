import { styled } from '@mui/material/styles'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, joinTitle } from '../../data/index.ts'
import { FOOT, PLAYER, type ReaderLayout } from '../../engine/layout.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { bookFont, ellipsis, fonts, role, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { ActionMenu, Button, IconButton, useMenu } from '../../ui/index.ts'
import { lookup } from '../lookup/index.ts'
import { reader, useReader } from './store.ts'

const Root = styled('header')({
  position: 'absolute',
  zIndex: 3,
  top: 8,
  left: 0,
  right: 'var(--panel)',
  height: 64,
  padding: '0 20px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  color: role('on-surface-variant'),
  pointerEvents: 'none',
  transition: 'opacity .2s',
  viewTransitionName: 'reader-head',
  '--button-bg': 'transparent',
  // 按钮垫了底色时，两个圆不能挨在一起
  '& > div': { display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' },
  '& > .start': { minWidth: 0, marginRight: 10 },
  '& > .end': { flex: 'none' },
  '& button': { backgroundColor: 'var(--button-bg)' },
  '& button:hover': { backgroundColor: 'var(--button-bg)' },
  // 盖在画上面时，按钮垫一块深色才看得清
  '&[data-over]:not([data-over=beside]) > .start, &[data-over=all] > .end': { color: '#fff', textShadow: '0 1px 6px #000c', '--icon-fg': '#fff', '--pressed-fg': '#fff', '--button-bg': '#0000004d' },
  '&[data-over][data-plain] > .start, &[data-over=all][data-plain] > .end': { color: role('on-hero'), textShadow: 'none', '--icon-fg': role('on-hero'), '--pressed-fg': role('on-hero'), '--button-bg': 'transparent' },
  '&[data-over][data-image] > .start, &[data-over=all][data-image] > .end': { '--button-bg': '#000000b3' },
  // 封面整张放在中间，按钮在它两边的浅底上
  '&[data-over=beside]': { '--button-bg': role('surface') },
  '&[data-scroll]': { top: 0, padding: '0 14px 0 8px', background: role('surface'), '&[data-over]': { background: 'none' } },
  '&[data-calm]': { opacity: 0, '& > div': { pointerEvents: 'none' } },
})
const Title = styled('span')({ fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 500, paddingRight: 12, transition: 'opacity .2s', ...ellipsis, '[data-over] &': { opacity: 0 } })
/** 写着现在这一章，点开是目录和书签。只有一章的书写着书名，点开是书签 */
const ChapterButton = styled(Button)({
  flex: '0 1 auto',
  height: 44,
  minWidth: 0,
  padding: '0 6px 0 10px',
  fontSize: typeSize.bodySmall,
  fontWeight: 500,
  color: 'inherit',
  '& > span:first-of-type:not(.MuiButton-endIcon)': ellipsis,
  '& > .MuiButton-endIcon': { flex: 'none', marginLeft: 2, '& > svg': { width: 18, height: 18 } },
})
const Folio = styled('span')({ display: 'flex', alignItems: 'center', marginRight: 6, fontSize: typeSize.caption, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', '.end > &[data-percent]': { '@media (max-width:339px)': { display: 'none' } } })
const Letters = styled('span')({ '&&': { width: 'auto', height: 'auto' }, font: `500 19px ${fonts.mincho}` })

const pageText = (t: TFunction<'reader'>, page: number, pages: number | null) => pages !== null && t('page', { n: page + 1, total: pages })

/** 比这窄就是手机，或者手机横着、旁边开着解析 */
const COMPACT = 520
const openLookUp = () => {
  lookup.visit()
  reader.lookUp(true)
}

interface HeaderProps {
  book: Book
  chapter: Chapter
  layout: ReaderLayout
  /** 还在扉页上 */
  onPlate: boolean
  calm: boolean
  page: number
  /** 刚打开时还不知道一共几页 */
  pages: number | null
  percent: number
  /** 翻过头还有没有别的章 */
  hasPrevious: boolean
  hasNext: boolean
  /** 眼前有没有书签。这里没有句子，夹不了书签时是 null */
  marked: boolean | null
  /** 这本书里有没有书签 */
  anyMark: boolean
  onBack(): void
  onMark(): void
  onTurn(delta: number): void
}
export function Header({ book, chapter, layout, onPlate, calm, page, pages, percent, hasPrevious, hasNext, marked, anyMark, onBack, onMark, onTurn }: HeaderProps) {
  const { t } = useTranslation(['reader', 'common'])
  const titleOf = useChapterTitle()
  const listing = useReader((s) => (s.pop === 'contents' || s.pop === 'bookmarks' ? s.pop : null))
  const several = book.chapters.length > 1
  const list = several ? 'contents' : 'bookmarks'
  const { side, two, tight, paged } = layout
  /** 手机上只留最常用的，其余的收进“更多”，章名才写得下 */
  const compact = layout.width < COMPACT
  const more = useMenu()
  const name = several ? titleOf(chapter) : compact && book.section ? book.section : joinTitle(book.title, book.section)
  const arrows = side && paged && tight
  const cover = book.record.cover.kind
  const over = !onPlate ? undefined : side && !paged && cover === 'image' ? 'beside' : two ? 'start' : 'all'
  return (
    <Root data-over={over} data-plain={cover === 'title' ? '' : undefined} data-image={cover === 'image' && over !== 'beside' ? '' : undefined} data-scroll={side && paged ? undefined : ''} data-calm={calm ? '' : undefined}>
      <div className="start">
        <IconButton testId={ids.reader.back} size="medium" icon="back" label={t('backToShelf')} onClick={onBack} />
        {several || !onPlate || anyMark ? (
          <ChapterButton testId={ids.reader.contents} variant="text" iconEnd="chevronDown" title={t(several ? 'contentsTabs' : 'bookmark.title')} aria-expanded={!!listing} onClick={() => reader.toggle(listing ?? list)}>
            {several || !onPlate ? (
              <span lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }}>
                {name}
              </span>
            ) : (
              <span>{t('bookmark.title')}</span>
            )}
          </ChapterButton>
        ) : (
          <Title lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }} aria-hidden>
            {name}
          </Title>
        )}
      </div>
      <div className="end">
        {!hasFoot(layout) && (
          // 很窄的手机上留地方给章名。读到哪里，目录和播放条里都有
          <Folio data-testid={ids.reader.folio} data-percent={paged ? undefined : ''}>
            {arrows && <IconButton testId={ids.reader.previousPage} size="medium" icon="chevronLeft" label={t('previousPage')} disabled={page === 0 && !hasPrevious} onClick={() => onTurn(-1)} />}
            {paged ? pageText(t, page, pages) : t('percent', { n: percent })}
            {arrows && <IconButton testId={ids.reader.nextPage} size="medium" icon="chevronRight" label={t('nextPage')} disabled={pages !== null && page === pages - 1 && !hasNext} onClick={() => onTurn(1)} />}
          </Folio>
        )}
        <IconButton testId={ids.reader.bookmark} size="medium" icon="ribbon" disabled={marked === null} pressed={!!marked} label={t(marked ? 'bookmark.remove' : 'bookmark.add')} hint={t(marked ? 'bookmark.removeHint' : 'bookmark.addHint')} onClick={onMark} />
        {compact ? (
          <>
            <IconButton testId={ids.reader.tools} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={more.open} />
            <ActionMenu
              control={more}
              label={t('common:action.more')}
              groups={[
                [
                  { testId: ids.reader.find, icon: 'search', label: t('find'), onSelect: () => reader.toggle('find') },
                  { testId: ids.reader.lookUp, icon: 'ask', label: t('lookUp'), onSelect: openLookUp },
                  { testId: ids.reader.settings, icon: 'letters', label: t('settings'), onSelect: () => reader.toggle('settings') },
                ],
              ]}
            />
          </>
        ) : (
          <>
            <IconButton testId={ids.reader.find} size="medium" icon="search" label={t('find')} hint={t('findHint')} onClick={() => reader.toggle('find')} />
            <IconButton testId={ids.reader.lookUp} size="medium" icon="ask" label={t('lookUp')} hint={t('lookUpHint')} onClick={openLookUp} />
            <IconButton testId={ids.reader.settings} size="medium" glyph={<Letters aria-hidden="true">Aa</Letters>} label={t('settings')} onClick={() => reader.toggle('settings')} />
          </>
        )}
      </div>
    </Root>
  )
}

const Edge = styled('div')({
  position: 'absolute',
  zIndex: 2,
  top: '18%',
  bottom: '18%',
  width: 'max(44px,3.6vw)',
  '&[data-side=previous]': { left: 0 },
  '&[data-side=next]': { right: 'var(--panel)' },
  '& > button': { width: '100%', height: '100%', opacity: 0.6, borderRadius: 0, backgroundImage: 'none', '&:hover, &.Mui-focusVisible': { opacity: 1 }, '&.Mui-disabled': { visibility: 'hidden' } },
})
/** 页边两条长长的按钮，用来翻页 */
export function PageEdges({ first, last, onTurn }: { first: boolean; last: boolean; onTurn(delta: number): void }) {
  const { t } = useTranslation('reader')
  return (
    <>
      <Edge data-side="previous">
        <IconButton testId={ids.reader.previousPage} icon="chevronLeft" label={t('previousPage')} disabled={first} onClick={() => onTurn(-1)} />
      </Edge>
      <Edge data-side="next">
        <IconButton testId={ids.reader.nextPage} icon="chevronRight" label={t('nextPage')} disabled={last} onClick={() => onTurn(1)} />
      </Edge>
    </>
  )
}

/** 手机竖着翻页：两边放不下按钮，页数和按钮放在正文下面 */
export const hasFoot = (layout: ReaderLayout): boolean => layout.paged && !layout.side && layout.tight
const Foot = styled('div')({
  position: 'absolute',
  zIndex: 2,
  left: 0,
  right: 0,
  bottom: `calc(${PLAYER}px + ${SAFE_BOTTOM})`,
  height: FOOT,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 20,
  color: role('on-surface-variant'),
  '& > span': { margin: 0, minWidth: 64, justifyContent: 'center' },
  '& > .Mui-disabled': { visibility: 'hidden' },
})
export function PageFoot({ page, pages, first, last, onTurn }: { page: number; pages: number | null; first: boolean; last: boolean; onTurn(delta: number): void }) {
  const { t } = useTranslation('reader')
  return (
    <Foot>
      <IconButton testId={ids.reader.previousPage} size="medium" icon="chevronLeft" label={t('previousPage')} disabled={first} onClick={() => onTurn(-1)} />
      <Folio data-testid={ids.reader.folio}>{pageText(t, page, pages)}</Folio>
      <IconButton testId={ids.reader.nextPage} size="medium" icon="chevronRight" label={t('nextPage')} disabled={last} onClick={() => onTurn(1)} />
    </Foot>
  )
}
