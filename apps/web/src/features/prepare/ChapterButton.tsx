import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import type { Book, Chapter } from '../../data/index.ts'
import { measuredPercent, queue } from '../../engine/queue/index.ts'
import { ids } from '../../testids.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { useExplained } from '../explain/index.ts'
import { isWorth, jobOf, stateOf } from './plan.ts'
import { openPrepare } from './store.ts'

/** 目录里每章右边的按钮：还没有解释、做了一部分、正在做、都有了。onOpen：先把目录收起来 */
export function ChapterButton({ book, chapter, title, onOpen }: { book: Book; chapter: Chapter; title: string; onOpen(): void }) {
  const { t } = useTranslation('prepare')
  const have = useExplained(book)
  const job = useStore(queue.jobs, (jobs) => jobOf(jobs, 'explain', book, chapter.id))
  if (!chapter.done || !isWorth(chapter)) return null
  const { state, done, total } = stateOf(book, chapter, have, !!job)
  const percent = job ? measuredPercent(job) : Math.floor((done / total) * 100)
  return (
    <IconButton
      testId={ids.reader.contentsPrepare}
      data-id={chapter.id}
      data-state={state}
      size="medium"
      {...(state === 'none' || state === 'all' ? { icon: state === 'all' ? ('check' as const) : ('spark' as const) } : { ring: { percent, idle: job?.state !== 'running', icon: 'spark' as const, bad: !!job?.error } })}
      label={t(`chapter.${state}`, { title, count: done, total })}
      onClick={() => {
        onOpen()
        openPrepare({ bookId: book.id, chapterId: chapter.id })
      }}
    />
  )
}

/** 差得多的时候才值得说 */
const MANY = 10
/** 正在查一句的时候，旁边的“准备整章” */
export function PrepareLink({ book, chapter }: { book: Book; chapter: Chapter }) {
  const { t } = useTranslation('prepare')
  const have = useExplained(book)
  const job = useStore(queue.jobs, (jobs) => jobOf(jobs, 'explain', book, chapter.id))
  const { done, total } = stateOf(book, chapter, have, !!job)
  if (job || total - done < MANY) return null
  return (
    <Button testId={ids.reader.prepare} size="small" onClick={() => openPrepare({ bookId: book.id, chapterId: chapter.id })}>
      {t('whole')}
    </Button>
  )
}
