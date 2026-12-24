import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { downloadLog, report } from '../diagnostics.ts'
import { ids } from '../testids.ts'
import { Button } from './buttons.tsx'

export function LogDownload() {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const save = () => {
    try {
      report({ code: 'app.download', area: 'app', level: 'info' })
      downloadLog()
      setFailed(false)
    } catch {
      report({ code: 'app.download', area: 'app', level: 'error', visible: true })
      setFailed(true)
    }
  }
  return (
    <>
      <Button testId={ids.app.logDownload} onClick={save} variant="tonal">
        {t('diagnostics.download')}
      </Button>
      {failed && (
        <p role="alert" data-testid={ids.app.logFailure}>
          {t('diagnostics.failed')}
        </p>
      )}
    </>
  )
}
