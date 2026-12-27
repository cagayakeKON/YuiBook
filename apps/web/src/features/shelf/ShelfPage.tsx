import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type ReactNode, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, recentBooks, setSettings, useCurrentBook, useData, useDataShallow, useSettings } from '../../data/index.ts'
import { swapView } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { visuallyHidden } from '../../theme/index.ts'
import { Page, useKeepScroll, usePageColors } from '../../ui/index.ts'
import { StandaloneHint } from '../pwa/index.ts'
import { EmptyShelf } from './EmptyShelf.tsx'
import { Library } from './Library.tsx'
import { OpenBook } from './OpenBook.tsx'
import { PhoneShelf } from './PhoneShelf.tsx'
import { SavedSection } from './Saved.tsx'
import { Spines } from './Spines.tsx'
import { Top } from './spread.ts'
import { setShelf, spineOrder, swapSpines, useShelf } from './store.ts'

const SPINES = 7
const Title = styled('h1')(visuallyHidden)

/** bar 是手机上最上面的一行，由外壳给 */
export function ShelfPage({ bar }: { bar: ReactNode }) {
  const { t } = useTranslation(['shelf', 'common'])
  const books = useData((s) => s.library.books)
  const recent = useDataShallow(recentBooks)
  const known = useShelf((s) => s.order)
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true })
  const keep = useKeepScroll('shelf')
  const hideSamples = useSettings((s) => s.hideSampleBooks)
  const current = useCurrentBook()
  const open = hideSamples && current?.record.sample ? books.find((b) => !b.record.sample) : current
  usePageColors(open && faceOf(open).look)
  const order = useMemo(() => spineOrder(known, books, recent), [known, books, recent])
  // 书没有增减时顺序不变，就不用再记一次
  useEffect(() => {
    if (order.join() !== known.join()) setShelf({ order })
  }, [order, known])
  const visible = useMemo(() => {
    const map = new Map(books.map((b) => [b.id, b]))
    return order.flatMap((id) => {
      const b = map.get(id)
      return b && (!hideSamples || !b.record.sample) ? [b] : []
    })
  }, [order, books, hideSamples])
  if (phone && current) return <PhoneShelf bar={bar} books={visible} open={open} />
  const others = visible.filter((b) => b.id !== open?.id)
  const pick = (book: Book) =>
    swapView(() => {
      if (open) setShelf({ order: swapSpines(order, book.id, open.id) })
      setSettings({ openBookId: book.id })
    })
  return (
    <Page testId={ids.shelf.page} state={current ? 'ready' : 'empty'} scrollRef={keep}>
      {bar}
      {current ? (
        <>
          <Title>{t('common:nav.shelf')}</Title>
          <StandaloneHint />
          {open && (
            <Top aria-label={t('reading')}>
              <OpenBook key={open.id} book={open} />
              <Spines books={others.slice(0, SPINES)} onPick={pick} />
            </Top>
          )}
          <Library />
          <SavedSection />
        </>
      ) : (
        <EmptyShelf />
      )}
    </Page>
  )
}
