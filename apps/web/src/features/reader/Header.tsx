import { styled } from '@mui/material/styles'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, joinTitle } from '../../data/index.ts'
import { FOOT, PLAYER, type ReaderLayout } from '../../engine/layout.ts'
import { useBookProgress, useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, ellipsis, fadeBelow, fonts, radius, role, SAFE_BOTTOM, SAFE_TOP, typeSize } from '../../theme/index.ts'
import { ActionMenu, Button, IconButton, useMenu } from '../../ui/index.ts'
import { lookup } from '../lookup/index.ts'
import { reader, useReader } from './store.ts'

const Root = styled('header')({
  position: 'absolute',
  zIndex: 3,
  top: `calc(8px + ${SAFE_TOP})`,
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
  'html[data-opening] &:not([data-closed] *)': { viewTransitionName: 'reader-head' },
  '--button-bg': 'transparent',
  '& > div': { display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' },
  '& > .start': { minWidth: 0, marginRight: 10 },
  '& > .end': { flex: 'none' },
  '&[data-compact] > .end:has(button:nth-of-type(4)) > span': { display: 'none' },
  '&[data-compact]': { paddingInline: 8, '& > .start': { marginRight: 4 }, '& > div': { gap: 2 } },
  '& button': { backgroundColor: 'var(--button-bg)' },
  '& button:hover': { backgroundColor: 'var(--button-bg)' },
  // 盖在画上面时，两头各垫一条半透明的深色，里面的按钮不再各垫一块
  '&[data-over]:not([data-over=beside]) > .start, &[data-over=all] > .end': { color: '#fff', '--icon-fg': '#fff', '--pressed-fg': '#fff', borderRadius: radius.outer, background: '#00000094', backdropFilter: 'blur(16px)' },
  '&[data-over]:not([data-over=beside]) > .start > button:last-child': { paddingRight: 12 },
  '&[data-over][data-plain] > .start, &[data-over=all][data-plain] > .end': { color: role('on-hero'), '--icon-fg': role('on-hero'), '--pressed-fg': role('on-hero'), background: 'none', backdropFilter: 'none' },
  '&[data-over][data-image] > .start, &[data-over=all][data-image] > .end': { background: '#000000b3' },
  // 封面整张放在中间，按钮在它两边的浅底上
  '&[data-over=beside]': { '--button-bg': role('surface') },
  '&[data-scroll]': { top: 0, height: `calc(64px + ${SAFE_TOP})`, padding: `${SAFE_TOP} 14px 0 8px`, background: role('surface'), '&[data-over]': { background: 'none' } },
  // 往下滚时，正文到书眉下面慢慢变淡，不把一行字切成两半
  '&[data-flow]:not([data-over])::after': fadeBelow(role('surface')),
  '&[data-calm]': { opacity: 0, '& > div': { pointerEvents: 'none' } },
})
/** 写着现在这一章，点开是目录和书签。只有一章的书写着书名，点开是书签 */
const ChapterButton = styled(Button)({
  flex: '0 1 auto',
  height: 44,
  minWidth: 44,
  padding: '0 6px 0 10px',
  fontSize: typeSize.bodySmall,
  fontWeight: 500,
  color: 'inherit',
  '& > span:first-of-type:not(.MuiButton-endIcon)': ellipsis,
  '& > .MuiButton-endIcon': { flex: 'none', marginLeft: 2, '& > svg': { width: 18, height: 18 } },
})
const Folio = styled('span')({
  display: 'flex',
  alignItems: 'center',
  marginRight: 6,
  fontSize: typeSize.caption,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  '& small': { fontSize: typeSize.captionSmall, marginLeft: 6 },
  '& > span[data-narrow]': { display: 'grid', justifyItems: 'center', lineHeight: '17px', '& small': { marginLeft: 0, textAlign: 'center', whiteSpace: 'normal', maxWidth: 54 } },
  '[data-over=all]:not([data-plain]) &': { marginLeft: 14, marginRight: 4 },
})
const Badge = styled('b')({ position: 'absolute', top: 2, right: 2, minWidth: 17, fontSize: typeSize.captionSmall, lineHeight: '17px', fontVariantNumeric: 'tabular-nums', background: role('primary'), color: role('on-primary'), borderRadius: corner.chip, pointerEvents: 'none' })
const Letters = styled('span')({ '&&': { width: 'auto', height: 'auto' }, font: `500 19px ${fonts.mincho}` })

const pageText = (t: TFunction<'reader'>, page: number, pages: number | null) => pages !== null && t('page', { n: page + 1, total: pages })

/** 比这窄就是手机，或者手机横着、旁边开着解析 */
const COMPACT = 520
/** 旁边开着解析、正文拉得比这窄时，翻页的箭头中间不写页数，章名才写得下 */
const NO_COUNT = 440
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
  /** 已经是全书的第一页、最后一页，再翻也没有了 */
  first: boolean
  last: boolean
  /** 眼前有几条书签。这里没有句子，夹不了书签时是 null */
  marked: number | null
  onBack(): void
  bar: boolean
  playing: boolean
  onBar(): void
  onPause(): void
  onMark(): void
  onTurn(delta: number): void
}
export function Header({ bar, playing, onBar, onPause, book, chapter, layout, onPlate, calm, page, pages, percent, first, last, marked, onBack, onMark, onTurn }: HeaderProps) {
  const { t } = useTranslation(['reader', 'common'])
  const titleOf = useChapterTitle()
  const progressOf = useBookProgress()
  const listing = useReader((s) => (s.pop === 'contents' || s.pop === 'bookmarks' ? s.pop : null))
  const several = book.chapters.length > 1
  const list = several ? 'contents' : 'bookmarks'
  const { side, two, tight, paged } = layout
  /** 手机上只留最常用的，其余的收进“更多”，章名才写得下 */
  const compact = layout.width < COMPACT
  const more = useMenu()
  const name = several ? titleOf(chapter) : compact && book.section ? book.section : joinTitle(book.title, book.section)
  const arrows = side && paged && tight
  const summary = progressOf(book, chapter, percent)
  const bookmark = marked && marked > 1 ? t('bookmark.multiple', { count: marked }) : null
  const cover = book.record.cover.kind
  const over = !onPlate ? undefined : side && !paged && cover === 'image' ? 'beside' : two ? 'start' : 'all'
  return (
    <Root data-reader-header="" data-compact={compact || undefined} data-over={over} data-plain={cover === 'title' ? '' : undefined} data-image={cover === 'image' && over !== 'beside' ? '' : undefined} data-scroll={side && paged ? undefined : ''} data-flow={paged ? undefined : ''} data-calm={calm ? '' : undefined}>
      <div className="start">
        <IconButton testId={ids.reader.back} size="medium" icon="back" label={t('backToShelf')} onClick={onBack} />
        <ChapterButton testId={ids.reader.contents} variant="text" iconEnd="chevronDown" title={`${name} · ${summary}`} aria-label={`${t(several ? 'contentsTabs' : 'bookmark.title')} · ${name} · ${summary}`} aria-expanded={!!listing} onClick={() => reader.toggle(listing ?? list)}>
          {several || !onPlate ? (
            <span lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }}>
              {name}
            </span>
          ) : (
            <span>{t('bookmark.title')}</span>
          )}
        </ChapterButton>
      </div>
      <div className="end">
        {!hasFoot(layout) && (
          // 很窄的手机上留地方给章名。读到哪里，目录和播放条里都有
          <Folio data-testid={ids.reader.folio} title={paged ? t('layoutPages') : summary} data-percent={paged ? undefined : ''}>
            {arrows && <IconButton testId={ids.reader.previousPage} size="medium" icon="chevronLeft" label={t('previousPage')} disabled={first} onClick={() => onTurn(-1)} />}
            {paged && pages !== null && !(arrows && layout.width < NO_COUNT) && (
              <span data-narrow={arrows || undefined}>
                {pageText(t, page, pages)}
                <small>{t(arrows ? 'chapterPagesShort' : 'chapterPages')}</small>
              </span>
            )}
            {!paged && t('percent', { n: percent })}
            {arrows && <IconButton testId={ids.reader.nextPage} size="medium" icon="chevronRight" label={t('nextPage')} disabled={last} onClick={() => onTurn(1)} />}
          </Folio>
        )}
        {!bar && playing && <IconButton testId={ids.reader.quickPause} size="medium" icon="pause" label={t('bar.pause')} onClick={onPause} />}
        <IconButton testId={ids.reader.barToggle} size="medium" icon="headphones" pressed={bar} label={t(bar ? 'bar.collapse' : 'bar.show')} onClick={onBar} />
        <IconButton
          testId={ids.reader.bookmark}
          size="medium"
          icon="ribbon"
          disabled={marked === null}
          pressed={!!marked}
          label={bookmark ?? t(marked ? 'bookmark.remove' : 'bookmark.add')}
          hint={bookmark ?? t(marked ? 'bookmark.removeHint' : 'bookmark.addHint')}
          glyph={bookmark && <Badge aria-hidden="true">{marked}</Badge>}
          onClick={onMark}
        />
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
  '& > button': { width: '100%', height: '100%', opacity: 0.6, borderRadius: 0, backgroundImage: 'none', '&::after': { inset: 0 }, '&:hover, &.Mui-focusVisible': { opacity: 1 }, '&.Mui-disabled': { visibility: 'hidden' } },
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
  bottom: `calc(var(--player-space, ${PLAYER}px) + ${SAFE_BOTTOM})`,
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
      <Folio data-testid={ids.reader.folio} title={t('layoutPages')}>
        {pageText(t, page, pages)}
        {pages !== null && <small>{t('chapterPages')}</small>}
      </Folio>
      <IconButton testId={ids.reader.nextPage} size="medium" icon="chevronRight" label={t('nextPage')} disabled={last} onClick={() => onTurn(1)} />
    </Foot>
  )
}
