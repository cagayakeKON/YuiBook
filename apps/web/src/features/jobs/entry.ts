import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { JobKind } from '../../data/index.ts'
import { queue, summary } from '../../engine/queue/index.ts'
import type { IconName } from '../../ui/index.ts'

const ICONS: Record<JobKind, IconName> = { import: 'book', align: 'audio', speech: 'speak', explain: 'spark', upload: 'upload', download: 'download' }

/** 导航栏和手机书架上的入口。没有任务就是 null，不出现 */
export function useJobsEntry() {
  const { t } = useTranslation('jobs')
  const now = useStore(
    queue.jobs,
    useShallow((jobs) => summary(Object.values(jobs))),
  )
  if (!now) return null
  const { percent, state, kind } = now
  const short = state === 'running' ? (percent === null ? t('processing') : t('percent', { percent })) : t(`short.${state}`)
  return { title: t('title'), short, label: t('entry', { state: short }), state, ring: { percent, idle: state !== 'running', icon: state === 'done' ? ('check' as const) : ICONS[kind], bad: state === 'stopped' } }
}
