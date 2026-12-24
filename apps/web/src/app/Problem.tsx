import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { report } from '../diagnostics.ts'
import { ids } from '../testids.ts'
import { BlankBook, Button } from '../ui/index.ts'
import { LogDownload } from '../ui/LogDownload.tsx'

/** 画面出错，或者打不开本机数据 */
export function Problem({ start = false, space = false, jobs = false }: { start?: boolean; space?: boolean; jobs?: boolean }) {
  useEffect(() => {
    if (!start) report({ area: 'app', level: 'critical', code: 'app.render', visible: true })
  }, [start])
  const { t } = useTranslation()
  const reason = () => {
    if (space) return t('diagnostics.space')
    if (jobs) return t('diagnostics.queue')
    return start ? t('error.startText') : t('error.text')
  }
  return (
    <BlankBook
      testId={ids.app.error}
      icon="book"
      title={start ? t('error.start') : t('error.title')}
      action={
        <>
          <LogDownload />
          <Button testId={ids.app.reload} variant="accent" size="large" onClick={() => location.assign('/')}>
            {t('error.reload')}
          </Button>
        </>
      }
    >
      {reason()}
    </BlankBook>
  )
}
