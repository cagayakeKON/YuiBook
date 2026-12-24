import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { Button } from '../../ui/index.ts'
export function Incomplete({ retry }: { retry: () => void }) {
  const { t } = useTranslation()
  return (
    <p role="alert">
      {t('error.search')}{' '}
      <Button testId={ids.app.retrySearch} onClick={retry}>
        {t('action.retry')}
      </Button>
    </p>
  )
}
