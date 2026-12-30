import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type Book, type Bookmark, percentOf } from '../../data/index.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText, Icon, IconButton, Pressable } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'

const Item = styled('li')({ display: 'flex', alignItems: 'center', gap: 2 })
const Row = styled(Pressable)({
  flex: 1,
  minWidth: 0,
  display: 'block',
  padding: '10px 14px',
  minHeight: 52,
  borderRadius: corner.control,
  '&[aria-current]': { color: role('on-primary-container'), background: role('primary-container') },
  '& > b': { fontSize: typeSize.bodyLarge, lineHeight: '28px', fontWeight: 600, ...lineClamp(2) },
  '& > small': { display: 'flex', gap: 12, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums', '& > span': ellipsis },
})
const Empty = styled('p')({ display: 'flex', gap: 12, padding: '14px 14px 16px', fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty' })

/** 这本书里的书签。点一下就过去 */
export function Bookmarks({ book, all, visible, onGo, onRemove }: { book: Book; all: Bookmark[]; visible: Bookmark[]; onGo(index: number): void; onRemove(mark: Bookmark): void }) {
  const { t } = useTranslation('reader')
  const titleOf = useChapterTitle()
  if (!all.length)
    return (
      <Empty data-testid={ids.reader.bookmarksEmpty}>
        <Icon name="ribbon" />
        {t('bookmark.empty')}
      </Empty>
    )
  return (
    <ul>
      {all.map((m) => {
        const chapter = book.chapterAt(m.index)
        const id = book.ids[m.index]
        const title = chapter && book.chapters.length > 1 ? titleOf(chapter) : ''
        return (
          <Item key={m.ids[0]}>
            <Row data-testid={ids.reader.bookmarkItem} data-id={id} aria-current={visible.includes(m) || undefined} onClick={() => onGo(m.index)}>
              <BookText as="b" lang={book.lang}>
                <InlineText place={{ book, index: m.index }} text={m.text} />
              </BookText>
              <small>
                {visible.includes(m) && <strong>{t('bookmark.here')}</strong>}
                {/* 夹在章名上的，不用再写一遍 */}
                {title && title !== m.text.trim() && <span lang={book.lang.code}>{title}</span>}
                {t('percent', { n: percentOf(book, m.index) })}
              </small>
            </Row>
            <IconButton testId={ids.reader.bookmarkRemove} data-id={id} size="medium" icon="close" label={t('bookmark.remove')} onClick={() => onRemove(m)} />
          </Item>
        )
      })}
    </ul>
  )
}
