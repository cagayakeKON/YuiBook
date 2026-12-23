import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { queue } from '../../engine/queue/index.ts'
import { chaptersOf, importJob } from '../../engine/text/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'

const Root = styled('span')({ display: 'block', color: role('primary'), fontVariantNumeric: 'tabular-nums', '&[data-state=error]': { color: role('error') }, '&[data-state=paused]': { color: 'inherit' } })
/** 导入还没有做完的书：做到第几章，或者停下来了。做完就不显示 */
export function ImportState({ bookId }: { bookId: string }) {
  const { t } = useTranslation('shelf')
  const job = useStore(queue.jobs, (jobs) => jobs[importJob(bookId)])
  if (!job) return null
  const { done, total } = chaptersOf(job)
  return (
    <Root data-testid={ids.shelf.importing} data-id={bookId} data-state={job.state === 'failed' ? 'error' : job.state === 'paused' ? 'paused' : 'loading'}>
      {job.state === 'failed' ? t('importStopped') : job.state === 'paused' ? t('importPaused') : done < total ? t('importing', { done, total }) : t('importingPictures')}
    </Root>
  )
}
