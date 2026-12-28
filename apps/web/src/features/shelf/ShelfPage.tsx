import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, recentBooks, setSettings, useCurrentBook, useData, useDataShallow, useSettings } from '../../data/index.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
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
import { useBookVolumes } from './volumes.ts'

const SPINES = 7
const Title = styled('h1')(visuallyHidden)

// 切换预览和收回旧画时，下面的书库和收藏只跟随各自订阅的数据更新。
const ShelfContents = memo(function ShelfContents() {
  return (
    <>
      <Library />
      <SavedSection />
    </>
  )
})

/** bar 是手机上最上面的一行，由外壳给 */
export function ShelfPage({ bar }: { bar: ReactNode }) {
  const { t } = useTranslation(['shelf', 'common'])
  const books = useData((s) => s.library.books)
  const recent = useDataShallow(recentBooks)
  const known = useShelf((s) => s.order)
  const top = useRef<HTMLElement>(null)
  // undefined 是首次入场，null 是已完成切换。只在过渡期间保留上一本的画。
  const [swap, setSwap] = useState<{ from: string; to: string } | null>()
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
  const previous = !phone && swap && swap.to === open?.id ? visible.find((b) => b.id === swap.from) : undefined
  useLayoutEffect(() => {
    if (!swap) return
    // 新画始终铺满原位。两张旧画各自在自己的圆角边界内滑出，不缩放、不露底，也不叠字。
    const old = top.current?.querySelectorAll<HTMLElement>('[data-previous-face]')
    const moves = Array.from(old ?? [], (el) => {
      const end = el.dataset.previousFace === 'cover' ? '-100%' : '100%'
      return el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${end})` }], { duration: 260, easing: 'cubic-bezier(.25,0,.15,1)', fill: 'both' })
    })
    let active = true
    void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
      if (active) setSwap(null)
    })
    return () => {
      active = false
      for (const a of moves) a.cancel()
    }
  }, [swap])
  const others = useMemo(() => visible.filter((b) => b.id !== open?.id), [visible, open])
  useBookVolumes(others, recent, SPINES, !phone && !!open)
  if (phone && current) return <PhoneShelf bar={bar} books={visible} open={open} />
  const pick = (book: Book) => {
    if (!open) return
    setSwap(prefersReducedMotion() || document.hidden ? null : { from: open.id, to: book.id })
    setShelf({ order: swapSpines(order, book.id, open.id) })
    setSettings({ openBookId: book.id })
  }
  return (
    <Page testId={ids.shelf.page} state={current ? 'ready' : 'empty'} scrollRef={keep}>
      {bar}
      {current ? (
        <>
          <Title>{t('common:nav.shelf')}</Title>
          <StandaloneHint />
          {open && (
            <Top ref={top} aria-label={t('reading')} data-shelf-swapped={swap !== undefined ? '' : undefined} data-shelf-changing={previous ? '' : undefined}>
              <OpenBook book={open} previous={previous} />
              <Spines books={others.slice(0, SPINES)} onPick={pick} replaced={previous?.id} picked={open} />
            </Top>
          )}
          <ShelfContents />
        </>
      ) : (
        <EmptyShelf />
      )}
    </Page>
  )
}
