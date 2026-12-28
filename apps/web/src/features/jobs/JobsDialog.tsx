import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { create, useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { type Job, useData } from '../../data/index.ts'
import { isShared, queue, type Shared } from '../../engine/queue/index.ts'
import { hasNativeAiQueue, hasNativeTransfer, isDesktop } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, Dialog, FootNote, Notice } from '../../ui/index.ts'
import { accountDialog } from '../account/index.ts'
import { openCloudSpace, openSettings, serviceNames } from '../settings/index.ts'
import { JobRow } from './JobRow.tsx'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))
export const jobsVisible = () => useOpen.getState().open
export const openJobs = (): void => useOpen.setState({ open: true })
/** 都做完了，看过一眼就不用再留着 */
function close(): void {
  useOpen.setState({ open: false })
  const all = Object.values(queue.jobs.getState())
  if (all.every((j) => j.state === 'done')) for (const j of all) queue.drop(j.id)
}

const Heading = styled('h3')({ fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant'), margin: '20px 0 8px' })
const None = styled('p')({ padding: '28px 0 12px', fontSize: typeSize.body, lineHeight: '24px', color: role('on-surface-variant') })

const GROUPS: { name: 'running' | 'stopped' | 'waiting' | 'done'; has(job: Job): boolean }[] = [
  { name: 'stopped', has: (j) => j.state === 'paused' || j.state === 'failed' },
  { name: 'running', has: (j) => j.state === 'running' },
  { name: 'waiting', has: (j) => j.state === 'waiting' },
  { name: 'done', has: (j) => j.state === 'done' },
]

/** 好几件事因为同一个原因停下时，只在最上面说一次 */
function Stopped({ reason }: { reason: Shared }) {
  const { t } = useTranslation('jobs')
  if (reason === 'offline')
    return (
      <Notice testId={ids.jobs.notice} bad title={t('stop.offline')}>
        {t('stop.offlineDetail')}
      </Notice>
    )
  if (reason === 'cloud.full')
    return (
      <Notice
        testId={ids.jobs.notice}
        bad
        title={t('stop.full')}
        action={
          <Button testId={ids.jobs.openSpace} variant="tonal" onClick={openCloudSpace}>
            {t('openSpace')}
          </Button>
        }
      >
        {t('stop.fullDetail')}
      </Notice>
    )
  if (reason === 'cloud.signedOut')
    return (
      <Notice
        testId={ids.jobs.notice}
        bad
        title={t('stop.signedOut')}
        action={
          <Button testId={ids.jobs.signIn} variant="tonal" onClick={() => accountDialog.open({ at: 'signIn', email: useAccount.getState().here?.email ?? '' })}>
            {t('signIn')}
          </Button>
        }
      >
        {t('stop.signedOutDetail')}
      </Notice>
    )
  const [id, what] = reason.split('.') as ['openrouter' | 'deepgram', 'key' | 'credit']
  const service = serviceNames[id]
  return (
    <Notice
      testId={ids.jobs.notice}
      bad
      title={t(`stop.${what}`, { service })}
      action={
        <Button testId={ids.jobs.openSettings} variant="tonal" onClick={() => openSettings('keys', close)}>
          {t('openSettings')}
        </Button>
      }
    >
      {t(`stop.${what}Detail`, { service })}
    </Notice>
  )
}

/** 后台任务：导入、对齐、朗读、解释、上传和下载 */
export function JobsDialog() {
  const { t } = useTranslation(['jobs', 'common'])
  const { open } = useOpen()
  const all = Object.values(useStore(queue.jobs)).sort((a, b) => a.order - b.order)
  const reasons = [...new Set(all.map((j) => j.error).filter(isShared))]
  const going = all.filter((j) => j.state === 'running' || j.state === 'waiting').length
  // 改了解释语言后，能继续的集合也会改变；和实际执行共用同一个筛选条件。
  useData((s) => s.records.books)
  const paused = all.filter((j) => queue.canResume(j)).length
  return (
    <Dialog
      testId={ids.jobs.dialog}
      open={open}
      size="form"
      title={t('title')}
      onClose={close}
      closeId={ids.jobs.close}
      extra={
        going > 1 || paused > 1 ? (
          <>
            {going > 1 && (
              <Button testId={ids.jobs.pauseAll} onClick={queue.pauseAll}>
                {t('pauseAll')}
              </Button>
            )}
            {paused > 1 && (
              <Button testId={ids.jobs.resumeAll} onClick={queue.resumeAll}>
                {t('resumeAll', { count: paused })}
              </Button>
            )}
          </>
        ) : null
      }
    >
      {reasons.map((reason) => {
        const count = all.filter((j) => queue.canResume(j, reason)).length
        return (
          <section key={reason}>
            <Stopped reason={reason} />
            {count > 0 && (
              <Button testId={ids.jobs.recover} data-id={reason} variant="tonal" onClick={() => queue.recovered(reason)} sx={{ mt: 3 }}>
                {t('recover', { count })}
              </Button>
            )}
          </section>
        )
      })}
      {GROUPS.map(({ name, has }) => {
        const jobs = all.filter(has)
        return (
          jobs.length > 0 && (
            <section key={name}>
              <Heading>{t(`group.${name}`)}</Heading>
              <ul>
                {jobs.map((j) => (
                  <JobRow key={j.id} job={j} onLeave={close} />
                ))}
              </ul>
            </section>
          )
        )
      })}
      {all.length ? <FootNote sx={{ mt: 4 }}>{t(isDesktop() ? 'desktopNote' : hasNativeAiQueue() || hasNativeTransfer() ? 'androidNote' : 'note')}</FootNote> : <None>{t('none')}</None>}
    </Dialog>
  )
}
