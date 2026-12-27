import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { diagnostics, type Notice, report } from '../diagnostics.ts'
import { queue } from '../engine/queue/index.ts'
import { attempt } from '../errors.ts'
import { jobsVisible, openJobs } from '../features/jobs/index.ts'
import { copyText } from '../platform/index.ts'
import { ids } from '../testids.ts'
import { Button, Dialog, toast, toastOpen, useToastOpen } from '../ui/index.ts'
import { LogCopy } from '../ui/LogCopy.tsx'

const reason = (n: Notice) => {
  switch (n.code) {
    case 'import.failed':
      return 'import'
    case 'sync.undo':
      return 'undoConflict'
    case 'storage.cache':
      return 'cache'
    case 'storage.undo':
      return 'undo'
    case 'account.signout':
      return 'signout'
    case 'storage.pause':
      return 'pause'
    case 'storage.read':
      return 'read'
    case 'keys.failed':
      return 'key'
    case 'lookup.failed':
      return 'lookup'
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
          if ((job.state !== 'failed' && job.state !== 'paused') || !job.error || ['storage.paid', 'storage.unsaved', 'storage.pause', 'storage.write'].includes(job.error)) continue
          report({ area: 'jobs', level: 'error', code: job.error, visible: jobsVisible(), recovering: job.error === 'offline' }, job)
        }
      }),
    [],
  )
  useEffect(() => {
    if (!notice || notice.level === 'critical' || busy || toastOpen()) return
    const job = notice.area === 'jobs'
    const retry = notice.retry
    const message = notice.message ?? t(`diagnostics.${reason(notice)}`)
    if (retry) {
      const run = async () => {
        report({ area: notice.area, level: 'info', code: 'storage.retry' })
        const result = await attempt(retry, notice)
        if (result.ok) toast(t('diagnostics.retried'))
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
  const { t } = useTranslation(['common', 'settings'])
  const interrupted = reason(notice)
  const heading = ['write', 'paid', 'usage', 'pause', 'lookup'].includes(interrupted) ? 'save' : ['space', 'account', 'signout'].includes(interrupted) ? 'account' : interrupted === 'job' ? 'job' : interrupted === 'key' ? 'key' : interrupted === 'import' ? 'import' : 'action'
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const close = () => {
    if (!saving) diagnostics.dismiss(notice)
  }
  const retry = async () => {
    if (!notice.retry || saving) return
    setSaving(true)
    report({ area: notice.area, level: 'info', code: 'storage.retry' })
    const result = await attempt(notice.retry, { area: notice.area, code: 'app.retry', level: 'error', visible: true })
    setSaving(false)
    if (result.ok) {
      report({ area: notice.area, level: 'info', code: 'storage.saved' })
      diagnostics.dismiss(notice)
      toast(t('diagnostics.retried'))
    } else setFailed(true)
  }
  return (
    <Dialog
      testId={ids.app.critical}
      open
      title={t(`settings:logs.${heading}`)}
      description={t(`diagnostics.${reason(notice)}`)}
      onClose={close}
      actions={
        <>
          <Button testId={ids.app.criticalClose} variant={notice.retry ? 'text' : 'filled'} disabled={saving} onClick={close}>
            {notice.retry ? t('action.close') : t('settings:logs.back')}
          </Button>
          {notice.retry && (
            <Button testId={ids.app.criticalRetry} disabled={saving} variant="filled" onClick={() => void retry()}>
              {t('diagnostics.retry')}
            </Button>
          )}
        </>
      }
    >
      {(!notice.retry || failed) && <p>{t('settings:logs.help')}</p>}
      <div style={{ marginTop: 12 }}>
        <LogCopy copyText={copyText} />
      </div>
      {failed && <p role="alert">{t('diagnostics.again')}</p>}
    </Dialog>
  )
}
