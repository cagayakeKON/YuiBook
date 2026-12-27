import type { ErrorInfo } from 'react'
import { useTranslation } from 'react-i18next'
import { report } from '../diagnostics.ts'
import { copyText } from '../platform/index.ts'
import { ids } from '../testids.ts'
import { BlankBook, Button } from '../ui/index.ts'
import { LogCopy } from '../ui/LogCopy.tsx'

/** 在路由捕获异常时记录一次，不依赖错误页的挂载次数。 */
export function reportRenderError(error: unknown, { errorInfo }: { errorInfo?: ErrorInfo }) {
  report({ area: 'app', level: 'critical', code: 'app.render', visible: true }, error, errorInfo?.componentStack)
}

/** 画面出错，或者打不开本机数据 */
export function Problem({ start = false, space = false, jobs = false }: { start?: boolean; space?: boolean; jobs?: boolean }) {
  const { t } = useTranslation(['common', 'settings'])
  const reason = () => {
    if (space) return t('diagnostics.space')
    if (jobs) return t('diagnostics.queue')
    return start ? t('error.startText') : t('error.text')
  }
  return (
    <BlankBook
      testId={ids.app.error}
      icon="warning"
      title={jobs ? t('settings:logs.tasks') : space ? t('settings:logs.account') : start ? t('error.start') : t('settings:logs.render')}
      action={
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Button testId={ids.app.reload} variant="accent" size="large" onClick={() => location.assign('/')}>
            {t('error.reload')}
          </Button>
          <LogCopy copyText={copyText} />
        </div>
      }
    >
      {reason()} {t('settings:logs.help')}
    </BlankBook>
  )
}
