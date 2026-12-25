import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button } from '../../ui/index.ts'
import { accountDialog } from '../account/index.ts'
import { usePwa, usePwaController, useSyncReadiness } from './usePwa.ts'

const Card = styled('aside')({
  margin: '16px 0 8px',
  padding: '16px 18px',
  borderRadius: radius.inner,
  background: role('paper'),
  border: `1px solid ${role('outline-variant')}`,
  color: role('on-surface'),
  '& > h2': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  '& > p': { marginTop: 4, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', maxWidth: '52em' },
  '& > .actions': { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 },
})

/**
 * 独立应用首次启动且仅有示例书时的可收起提示。
 * 绝不宣称检测到 Safari 里的资料，只说明如需取回已同步内容可登录同一账号。
 */
export function StandaloneHint() {
  const { t } = useTranslation('pwa')
  const state = usePwa()
  const controller = usePwaController()
  const { onlySamples, email } = useSyncReadiness()

  if (!state.standalone || email || state.dismissedStandaloneHint || !onlySamples) return null

  const dismiss = () => {
    controller.dismissStandaloneHint()
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })
  }

  return (
    <Card data-testid={ids.pwa.standaloneHint} aria-label={t('standalone.title')}>
      <h2>{t('standalone.title')}</h2>
      <p>{t('standalone.body')}</p>
      <p>{t('standalone.offlineNote')}</p>
      {state.offlineStatus === 'preparing' && <p>{t('status.offline.preparing')}</p>}
      {state.offlineStatus === 'failed' && <p>{t('status.offline.failed')}</p>}
      <div className="actions">
        <Button testId={ids.pwa.standaloneSignIn} variant="tonal" onClick={() => accountDialog.open({ at: 'signIn' })}>
          {t('action.signIn')}
        </Button>
        <Button testId={ids.pwa.standaloneDismiss} onClick={dismiss}>
          {t('action.continueSamples')}
        </Button>
        {state.offlineStatus === 'failed' && (
          <Button testId={ids.pwa.offlineRetry} onClick={() => void controller.retryOffline()}>
            {t('action.retryOffline')}
          </Button>
        )}
      </div>
    </Card>
  )
}
