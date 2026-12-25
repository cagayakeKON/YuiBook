import { useTranslation } from 'react-i18next'
import type { Book, Chapter } from '../data/index.ts'

/** 没有标题的章，用第几部分来叫 */
export function useChapterTitle(): (chapter: Chapter) => string {
  const { t } = useTranslation('reader')
  return (c) => c.title || (c.kind === 'body' ? t('untitled', { n: c.index + 1 }) : c.kind === 'front' ? t('front') : t('back'))
}

/** 第几章，共几章。封面、彩页、版权页不算章，停在那里时没有 */
export function chapterPlace(chapters: readonly Pick<Chapter, 'id' | 'kind'>[], id: string): { n: number; total: number } | undefined {
  const body = chapters.filter((c) => c.kind === 'body')
  const at = body.findIndex((c) => c.id === id)
  return at < 0 ? undefined : { n: at + 1, total: body.length }
}

/** 读到第几章、全书的多少。不在正文里时只写全书读到哪里 */
export function useBookProgress(): (book: Book, chapter: Chapter, progress: number) => string {
  const { t } = useTranslation('reader')
  return (book, chapter, progress) => {
    const place = chapterPlace(book.chapters, chapter.id)
    return place ? t('bookProgress', { ...place, progress }) : t('bookPercent', { progress })
  }
}
