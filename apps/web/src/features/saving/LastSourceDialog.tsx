import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { Button, Dialog } from '../../ui/index.ts'
import { lastSource } from './useSave.ts'
export function LastSourceDialog() {
  const { open, value } = lastSource.use()
  const { t } = useTranslation(['favorites', 'common'])
  if (!value) return null
  return (
    <Dialog
      open={open}
      testId={ids.favorites.lastDialog}
      title={t('lastTitle')}
      onClose={lastSource.close}
      onSubmit={() => {
        lastSource.close()
        value.submit()
      }}
      actions={
        <>
          <Button testId={ids.favorites.lastCancel} onClick={lastSource.close}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.favorites.lastConfirm} type="submit" variant="filled">
            {t('menu.remove')}
          </Button>
        </>
      }
    >
      <p>{t('lastBody', { text: value.record.text })}</p>
    </Dialog>
  )
}
