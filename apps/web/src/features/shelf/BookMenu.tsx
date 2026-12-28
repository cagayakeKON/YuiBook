import useMediaQuery from '@mui/material/useMediaQuery'
import { fromBook } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { faceOf, finishBook, positionOf, restartBook, run, setSettings, useData } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { ActionMenu, type MenuControl, Seal, scrollToTop, toast } from '../../ui/index.ts'
import { useCloudBook } from '../cloud/index.ts'
import { player } from '../player/index.ts'
import { openPrepare } from '../prepare/index.ts'
import { openShelfRecording } from '../sound/index.ts'
import { bookActions, bookMenu, changeCover, editBook } from './actions.ts'
import { BookSummary } from './BookHint.tsx'
import { PhoneMenu } from './PhoneMenu.tsx'
import { useRemoveBook } from './RemoveBookDialog.tsx'
import { endShelfSearch } from './store.ts'

/** 每个画面共用一个。书架和导航栏都打开它 */
export function BookMenu() {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const remove = useRemoveBook()
  const { bookId, place, library } = bookMenu()
  const book = useData((s) => s.library.book(bookId))
  const saved = useData((s) => [...s.records.favorites.values()].filter((f) => bookId && fromBook(f, bookId)).length)
  const at = useData((s) => (book ? positionOf(s, book) : -1))
  const away = useCloudBook(book)
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  if (!book) return null
  const control: MenuControl = { place, open: () => undefined, openAt: () => undefined, close: bookActions.close }
  const undo = { label: t('common:action.undo') }
  const { title } = book
  const quiet = () => {
    if (player.getState().bookId === book.id) player.dismiss()
  }
  const Menu = phone ? PhoneMenu : ActionMenu
  return (
    <Menu
      control={control}
      heading={
        !phone && place && 'x' in place ? (
          <BookSummary book={book} />
        ) : (
          <>
            <Seal face={faceOf(book)} size={phone ? 32 : 28} />
            <span>
              {title}
              {book.author && (
                <>
                  <br />
                  <small>{book.author}</small>
                </>
              )}
            </span>
          </>
        )
      }
      label={t('common:action.moreOf', { title })}
      groups={[
        [
          { testId: ids.shelf.menuOpen, icon: 'book', label: t('menu.open'), onSelect: () => go(paths.read(book.id), { book: book.id }) },
          phone &&
            library && {
              testId: ids.shelf.preview,
              icon: 'library',
              label: t('preview'),
              onSelect: () => {
                setSettings({ openBookId: book.id })
                endShelfSearch()
                requestAnimationFrame(() => scrollToTop(false))
              },
            },
          saved > 0 && { testId: ids.shelf.menuFavorites, icon: 'bookmark', label: t('menu.favorites', { count: saved }), onSelect: () => go(`${paths.favorites}?book=${encodeURIComponent(book.id)}`) },
        ],
        [
          { testId: ids.shelf.menuAudio, icon: 'audio', label: book.recording ? t('menu.audioSettings') : t('menu.uploadAudio'), onSelect: () => openShelfRecording(book) },
          { testId: ids.shelf.menuPrepare, icon: 'spark', label: t('menu.prepare'), onSelect: () => openPrepare({ bookId: book.id }) },
          away?.state === 'away' && { testId: ids.shelf.menuDownload, icon: 'download', label: t('menu.download', { size: away.total }), onSelect: away.act },
        ],
        [
          { testId: ids.shelf.menuEdit, icon: 'edit', label: t('menu.edit'), onSelect: () => editBook.open(book.id) },
          { testId: ids.shelf.menuCover, icon: 'image', label: t('menu.cover'), onSelect: () => changeCover.open(book.id) },
          at >= 0 && {
            testId: ids.shelf.menuRestart,
            icon: 'restore',
            label: t('menu.restart'),
            onSelect: () => {
              quiet()
              toast(t('restarted'), { ...undo, run: run(restartBook({ bookId: book.id })) })
            },
          },
          at < book.sentences.length - 1 && {
            testId: ids.shelf.menuFinish,
            icon: 'finish',
            label: t('menu.finish'),
            onSelect: () => {
              quiet()
              toast(t('finished', { title }), { ...undo, run: run(finishBook({ bookId: book.id })) })
            },
          },
        ],
        [
          {
            testId: ids.shelf.menuRemove,
            icon: 'delete',
            label: t('menu.remove'),
            danger: true,
            onSelect: () => {
              quiet()
              void remove(book)
            },
          },
        ],
      ]}
    />
  )
}
