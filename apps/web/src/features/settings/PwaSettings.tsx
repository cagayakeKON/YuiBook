import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button } from '../../ui/index.ts'
import { PwaSettingsPanel, usePwa } from '../pwa/index.ts'
import { manage, openPwaSettings, showSection } from './store.ts'

/** 低频操作只留文字入口，安装方式、离线状态和更新都在下一层。 */
export function PwaLink() {
  const { t } = useTranslation('pwa')
  const { nativeShell, standalone, installed } = usePwa()
  if (nativeShell) return null
  return (
    <Button testId={ids.pwa.settingsRow} data-id="pwa" data-return="pwa" edge="start" variant="text" size="small" iconEnd="chevronRight" sx={{ mt: 1.5, minHeight: 44, color: role('on-surface-variant') }} onClick={() => openPwaSettings(true)}>
      {standalone || installed ? t('phoneRow.offlineTitle') : t('phoneRow.installTitle')}
    </Button>
  )
}

export function PwaDetails({ phone = false, showSteps = false, onOpenJobs }: { phone?: boolean; showSteps?: boolean; onOpenJobs?(): void }) {
  return (
    <PwaSettingsPanel
      defaultShowSteps={phone || showSteps}
      heading={phone ? 'h3' : 'h4'}
      onOpenAccount={() => showSection('account')}
      onOpenCloud={() => {
        showSection('account')
        manage('cloud')
      }}
      onOpenJobs={onOpenJobs}
    />
  )
}
