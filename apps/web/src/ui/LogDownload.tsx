import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { downloadLog, report } from '../diagnostics.ts'
import { attempt } from '../errors.ts'
import { ids } from '../testids.ts'
import { Button } from './buttons.tsx'

/** 下载这台设备上的日志。done 在每次下载以后，不管成没成 */
export function useLogDownload(done?: () => void) {
  const [status, setStatus] = useState<'idle' | 'failed' | 'started'>('idle')
  const save = async () => {
    report({ code: 'app.download', area: 'app', level: 'info' })
    const result = await attempt(downloadLog, { code: 'app.download', area: 'app', level: 'error', visible: true })
    setStatus(result.ok ? 'started' : 'failed')
    done?.()
  }
  return { status, save }
}

/** 出错的画面上的下载按钮 */
export function LogDownload() {
  const { t } = useTranslation(['common', 'settings'])
  const { status, save } = useLogDownload()
  return (
    <>
      <Button testId={ids.app.logDownload} onClick={save} variant="text">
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
