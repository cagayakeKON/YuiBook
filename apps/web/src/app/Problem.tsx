import { useTranslation } from 'react-i18next'
import { ids } from '../testids.ts'
import { BlankBook, Button } from '../ui/index.ts'

/** 画面出错，或者打不开本机数据 */
export function Problem({ start = false }: { start?: boolean }) {
  const { t } = useTranslation()
  return (
    <BlankBook
      testId={ids.app.error}
      icon="book"
      title={start ? t('error.start') : t('error.title')}
      action={
        <Button testId={ids.app.reload} variant="accent" size="large" onClick={() => location.assign('/')}>
          {t('error.reload')}
        </Button>
      }
    >
      {start ? t('error.startText') : t('error.text')}
    </BlankBook>
  )
}
