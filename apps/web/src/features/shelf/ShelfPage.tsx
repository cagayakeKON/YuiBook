import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, recentBooks, setSettings, useCurrentBook, useData, useDataShallow } from '../../data/index.ts'
import { swapView } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { visuallyHidden } from '../../theme/index.ts'
import { Page, useKeepScroll, usePageColors } from '../../ui/index.ts'
import { player } from '../player/index.ts'
import { EmptyShelf } from './EmptyShelf.tsx'
import { Library } from './Library.tsx'
import { OpenBook } from './OpenBook.tsx'
import { SavedSection } from './Saved.tsx'
import { Spines } from './Spines.tsx'
import { setShelf, spineOrder, swapSpines, useShelf } from './store.ts'

const SPINES = 7
const Top = styled('section')(({ theme }) => ({
  display: 'grid',
  gap: 12,
  '--book-height': 'clamp(400px,60vh,640px)',
  [theme.containerQueries('page').up(620)]: { gap: 24 },
  [theme.containerQueries('page').up(940)]: { gridTemplateColumns: 'minmax(0,1fr) auto' },
  '@media (max-height:560px) and (min-width:600px)': { '--book-height': 'calc(100vh - 48px)' },
}))
const Title = styled('h1')(visuallyHidden)

/** bar 是手机上最上面的一行，由外壳给 */
export function ShelfPage({ bar }: { bar: ReactNode }) {
  const { t } = useTranslation(['shelf', 'common'])
  const books = useData((s) => s.library.books)
  const recent = useDataShallow(recentBooks)
  const known = useShelf((s) => s.order)
  const keep = useKeepScroll('shelf')
  const open = useCurrentBook()
  usePageColors(open && faceOf(open).look)
  const order = useMemo(() => spineOrder(known, books, recent), [known, books, recent])
  // 书没有增减时顺序不变，就不用再记一次
  useEffect(() => {
    if (order.join() !== known.join()) setShelf({ order })
  }, [order, known])
  const others = order.filter((id) => id !== open?.id).flatMap((id) => books.find((b) => b.id === id) ?? [])
  const pick = (book: Book) =>
    swapView(() => {
      if (player.getState().playing) player.stop()
      if (open) setShelf({ order: swapSpines(order, book.id, open.id) })
      setSettings({ openBookId: book.id })
    })
  return (
    <Page testId={ids.shelf.page} state={open ? 'ready' : 'empty'} scrollRef={keep}>
      {bar}
      {open ? (
        <>
          <Title>{t('common:nav.shelf')}</Title>
          <Top aria-label={t('reading')}>
            <OpenBook key={open.id} book={open} />
            <Spines books={others.slice(0, SPINES)} onPick={pick} />
          </Top>
          <Library />
          <SavedSection />
        </>
      ) : (
        <EmptyShelf />
      )}
    </Page>
  )
}
