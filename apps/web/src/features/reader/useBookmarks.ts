import { type DependencyList, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { addBookmark, type Book, type Bookmark, bookmarksOf, removeBookmarks, run, useData } from '../../data/index.ts'
import { toast } from '../../ui/index.ts'
import { reader } from './store.ts'
import type { Position } from './usePages.ts'

export function useBookmarks(book: Book) {
  const { t } = useTranslation(['reader', 'common'])
  const records = useData((s) => s.records.bookmarks)
  const all = useMemo(() => bookmarksOf(records, book), [records, book])
  return {
    all,
    add(index: number) {
      const sentenceId = book.ids[index]
      if (!sentenceId) return
      const undo = run(addBookmark({ bookId: book.id, sentenceId }))
      toast(t('bookmark.added'), { label: t('bookmark.see'), run: () => reader.show('bookmarks'), undo })
    },
    remove(marks: Bookmark[]) {
      toast(t('bookmark.removed'), { label: t('common:action.undo'), run: run(removeBookmarks({ ids: marks.flatMap((m) => m.ids) })) })
    },
  }
}

/** 眼前有没有书签。字号、方向一变，同一句会到别的页上，所以每次都从画面上量。画面变了就换一个 layout */
export function useMarked(all: Bookmark[], inView: Position['inView'], layout: DependencyList): Bookmark[] {
  const [marked, setMarked] = useState<Bookmark[]>([])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面变了才重新量，延后到绘制后避免阻塞首屏同步回流
  useEffect(() => {
    if (!all.length) {
      setMarked((old) => (old.length ? [] : old))
      return
    }
    const here = all.filter((m) => inView(m.index))
    setMarked((old) => (old.length === here.length && old.every((m, i) => m === here[i]) ? old : here))
  }, [all, ...layout])
  return marked
}
