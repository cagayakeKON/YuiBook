import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, bookVolume, faceOf, percentOf, positionOf, useData, volumeTitle } from '../../data/index.ts'
import { radius, typeSize } from '../../theme/index.ts'
import { Cover, MenuHint } from '../../ui/index.ts'

export function BookSummary({ book }: { book: Book }) {
  const { t } = useTranslation('shelf')
  const percent = useData((s) => percentOf(book, positionOf(s, book)))
  return (
    <>
      <Cover face={faceOf(book)} style={{ width: 64, borderRadius: radius.joint }} />
      <span style={{ display: 'grid', gap: 4, overflowWrap: 'anywhere', whiteSpace: 'normal', lineHeight: 1.45 }}>
        <b lang={book.lang.code}>{volumeTitle(book, bookVolume(book))}</b>
        {book.author && <span>{book.author}</span>}
        <span>{t('readSoFar', { percent })}</span>
      </span>
    </>
  )
}

export function BookHint({ book, children, placement }: { book: Book; children: ReactElement; placement: 'left' | 'right' }) {
  return (
    <MenuHint
      placement={placement}
      title={
        <span style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 6, fontSize: typeSize.caption }}>
          <BookSummary book={book} />
        </span>
      }
    >
      {children}
    </MenuHint>
  )
}
