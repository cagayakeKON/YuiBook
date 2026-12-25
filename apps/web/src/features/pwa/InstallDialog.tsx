import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { Dialog } from '../../ui/index.ts'
import { type PwaPanelActions, PwaSettingsPanel } from './InstallContent.tsx'
import { installDialog } from './usePwa.ts'

export function InstallDialog({ onOpenAccount, onOpenCloud, onOpenJobs }: Pick<PwaPanelActions, 'onOpenAccount' | 'onOpenCloud' | 'onOpenJobs'>) {
  const { t } = useTranslation('pwa')
  const { open, value } = installDialog.use()
  return (
    <Dialog testId={ids.pwa.dialog} open={open} size="medium" title={t('title')} onClose={installDialog.close} closeId={ids.pwa.dialogClose}>
      <div style={{ marginTop: 14 }}>
        <PwaSettingsPanel defaultShowSteps defaultShowSync={Boolean(value?.focusSync)} heading="h3" onOpenAccount={onOpenAccount} onOpenCloud={onOpenCloud} onOpenJobs={onOpenJobs} onDismissDialog={installDialog.close} />
      </div>
    </Dialog>
  )
}
