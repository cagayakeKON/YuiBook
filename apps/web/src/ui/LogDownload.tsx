import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { diagnostics, downloadLog, report } from '../diagnostics.ts'
import { attempt } from '../errors.ts'
import { ids } from '../testids.ts'
import { Button } from './buttons.tsx'

export function LogDownload({ summary = false }: { summary?: boolean }) {
  const { t, i18n } = useTranslation(['common', 'settings'])
  const [status, setStatus] = useState<'idle' | 'failed' | 'started'>('idle')
  const [scope, setScope] = useState(() => (summary ? diagnostics.summary() : null))
  const save = async () => {
    report({ code: 'app.download', area: 'app', level: 'info' })
    const result = await attempt(downloadLog, { code: 'app.download', area: 'app', level: 'error', visible: true })
    setStatus(result.ok ? 'started' : 'failed')
    if (summary) setScope(diagnostics.summary())
  }
  const date = (time: number) => new Date(time).toLocaleString(i18n.language)
  return (
    <>
      {scope && (
        <div data-testid={ids.settings.logSummary} aria-live="polite">
          <p>{t('settings:logs.scope', { count: scope.count })}</p>
          {scope.first !== undefined && scope.last !== undefined && (
            <p>
              {date(scope.first)} – {date(scope.last)}
            </p>
          )}
          <p>{scope.lastError ? t('settings:logs.recent', { when: date(scope.lastError.time), code: scope.lastError.code }) : t('settings:logs.none')}</p>
          {scope.temporary && <p>{t('settings:logs.temporary')}</p>}
          <Button testId={ids.settings.logRefresh} size="small" onClick={() => setScope(diagnostics.summary())}>
            {t('settings:logs.refresh')}
          </Button>
        </div>
      )}
      <Button testId={ids.app.logDownload} onClick={save} variant={summary ? 'tonal' : 'text'}>
        {status === 'failed' ? t('settings:logs.retry') : t('diagnostics.download')}
      </Button>
      {status === 'started' && <p role="status">{t('settings:logs.started')}</p>}
      {status === 'failed' && (
        <p role="alert" data-testid={ids.app.logFailure}>
          {t('diagnostics.failed')}
        </p>
      )}
    </>
  )
}
