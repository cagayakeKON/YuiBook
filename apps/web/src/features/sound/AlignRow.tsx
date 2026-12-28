import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import type { Book, Recording } from '../../data/index.ts'
import { alignable, alignJob, hearCost } from '../../engine/align/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { describeJob } from '../../i18n/job.ts'
import { ids } from '../../testids.ts'
import { radius, role, wellColor } from '../../theme/index.ts'
import { Icon, Pressable, Ring } from '../../ui/index.ts'
import { openJobs } from '../jobs/index.ts'
import { openAlign } from './AlignDialog.tsx'

const Root = styled(Pressable)({
  display: 'grid',
  gridTemplateColumns: '24px minmax(0,1fr) auto',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 64,
  padding: '8px 12px',
  marginBottom: 4,
  borderRadius: radius.field,
  fontSize: 'inherit',
  backgroundColor: wellColor,
  '& > svg:first-child': { color: role('primary') },
  '& small': { display: 'block', fontVariantNumeric: 'tabular-nums', textWrap: 'balance' },
})
/** 有几章，对好了几章 */
export const chaptersAligned = ({ rough }: Recording, { chapters }: Book): { count: number; total: number } => {
  const total = chapters.filter((c) => c.count).length
  return { total, count: total - rough.filter(Boolean).length }
}

/** 时间还是估计的录音：从这里开始用 AI 对齐。正在做就说做到哪里，点开看任务 */
export function AlignRow({ book, recording, onOpen }: { book: Book; recording: Recording; onOpen(): void }) {
  const { t } = useTranslation('sound')
  const { t: tasks, i18n } = useTranslation('jobs')
  const job = useStore(queue.jobs, (jobs) => jobs[alignJob(book.id)])
  const go = (open: () => void) => () => {
    onOpen()
    open()
  }
  const { count, total } = chaptersAligned(recording, book)
  if (job && job.state !== 'done') {
    const { percent, label, detail } = describeJob(job, tasks, i18n.language)
    const state = job.state === 'running' || job.state === 'waiting' ? job.state : 'stopped'
    return (
      <Root data-align="" data-testid={ids.sound.align} data-state={state} onClick={go(openJobs)}>
        <Ring percent={percent} idle={state !== 'running'} icon="audio" size={24} bad={job.error !== null} />
        <span>
          {t(`align.${state}`)}
          <small>{t('align.progress', { detail: [label, detail].filter(Boolean).join(' · ') })}</small>
        </span>
        <Icon name="chevronRight" size={20} />
      </Root>
    )
  }
  if (!alignable(book)) return null
  const cost = hearCost(recording.duration)
  return (
    <Root data-align="" data-testid={ids.sound.align} data-state="ready" onClick={go(() => openAlign(book))}>
      <Icon name="audio" />
      <span>
        {t(count ? 'align.again' : 'align.row')}
        <small>{count ? t('align.againHint', { count, total }) : cost !== null ? t('align.rowHint', { cost }) : t('align.rowHintPlain')}</small>
      </span>
      <Icon name="chevronRight" size={20} />
    </Root>
  )
}
