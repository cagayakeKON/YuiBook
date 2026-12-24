import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { diagnostics, type Notice, report } from '../diagnostics.ts'
import { queue } from '../engine/queue/index.ts'
import { jobsVisible, openJobs } from '../features/jobs/index.ts'
import { ids } from '../testids.ts'
import { Button, Dialog, toast, toastOpen, useToastOpen } from '../ui/index.ts'
import { LogDownload } from '../ui/LogDownload.tsx'

const reason = (n: Notice) => {
  switch (n.code) {
    case 'import.failed':
      return 'import'
    case 'sync.undo':
      return 'undoConflict'
    case 'storage.pause':
      return 'pause'
    case 'storage.write':
      return 'write'
    case 'storage.paid':
    case 'storage.answer':
      return 'paid'
    case 'storage.usage':
      return 'usage'
    case 'storage.space':
      return 'space'
    case 'storage.cleanup':
      return 'cleanup'
    case 'keys.remove':
      return 'key'
    case 'account.failed':
      return 'account'
    default:
      return n.area === 'jobs' ? 'job' : 'unexpected'
  }
}
export function Alerts() {
  const notice = useStore(diagnostics.notices, (s) => s[0])
  const busy = useToastOpen()
  const { t } = useTranslation()
  useEffect(
    () =>
      queue.jobs.subscribe((jobs, old) => {
        for (const job of Object.values(jobs)) {
          const before = old[job.id]
          if (!before || (before.state === job.state && before.error === job.error)) continue
          if (job.state === 'done') report({ code: 'task.done', area: 'jobs', level: 'info' })
          if ((job.state !== 'failed' && job.state !== 'paused') || !job.error || job.error.startsWith('storage.')) continue
          report({ area: 'jobs', level: 'error', code: job.error, visible: jobsVisible(), recovering: job.error === 'offline' })
        }
      }),
    [],
  )
  useEffect(() => {
    if (!notice || notice.level === 'critical' || busy || toastOpen()) return
    const job = notice.area === 'jobs'
    const retry = notice.retry
    const message = t(`diagnostics.${reason(notice)}`)
    if (retry) {
      const run = () => {
        report({ area: notice.area, level: 'info', code: 'storage.retry' })
        void retry().then(
          () => toast(t('diagnostics.retried')),
          () => report(notice),
        )
      }
      toast(message, { label: t('diagnostics.retry'), run, passing: true, unasked: true })
    } else if (!job || !jobsVisible()) {
      toast(message, job ? { label: t('diagnostics.task'), run: openJobs, passing: true } : undefined)
    }
    diagnostics.dismiss(notice)
  }, [notice, busy, t])
  return notice?.level === 'critical' ? <Critical notice={notice} key={`${notice.area}/${notice.code}/${notice.operation ?? ''}`} /> : null
}
function Critical({ notice }: { notice: Notice }) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const close = () => {
    if (!saving) diagnostics.dismiss(notice)
  }
  const retry = async () => {
    if (!notice.retry || saving) return
    setSaving(true)
    report({ area: notice.area, level: 'info', code: 'storage.retry' })
    try {
      await notice.retry()
      report({ area: notice.area, level: 'info', code: 'storage.saved' })
      diagnostics.dismiss(notice)
      toast(t('diagnostics.retried'))
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog
      testId={ids.app.critical}
      open
      title={t('diagnostics.critical')}
      description={t(`diagnostics.${reason(notice)}`)}
      onClose={close}
      actions={
        <>
          <Button testId={ids.app.criticalClose} disabled={saving} onClick={close}>
            {t('action.close')}
          </Button>
          {notice.retry && (
            <Button testId={ids.app.criticalRetry} disabled={saving} variant="filled" onClick={() => void retry()}>
              {t('diagnostics.retry')}
            </Button>
          )}
        </>
      }
    >
      <LogDownload />
      {failed && <p role="alert">{t('diagnostics.again')}</p>}
    </Dialog>
  )
}
