import { useTranslation } from 'react-i18next'
import type { Chapter } from '../../data/index.ts'

/** 没有标题的章，用第几部分来叫 */
export function useChapterTitle(): (chapter: Chapter) => string {
  const { t } = useTranslation('reader')
  return (c) => c.title || (c.kind === 'body' ? t('untitled', { n: c.index + 1 }) : c.kind === 'front' ? t('front') : t('back'))
}
