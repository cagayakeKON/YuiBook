import { styled } from '@mui/material/styles'
import { type KeyboardEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { syncNow } from '../../data/sync/index.ts'
import { canShowInstallInvite } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { joinedRows, radius, role, typeSize } from '../../theme/index.ts'
import { Button, FootNote } from '../../ui/index.ts'
import { accountDialog } from '../account/index.ts'
import { usePwa, usePwaController, useSyncReadiness } from './usePwa.ts'

export interface PwaPanelActions {
  onOpenAccount?(): void
  onOpenCloud?(): void
  onOpenJobs?(): void
  onDismissDialog?(): void
  defaultShowSteps?: boolean
  defaultShowSync?: boolean
  heading?: 'h3' | 'h4'
}

const Stack = styled('div')({ display: 'grid', gap: 14 })
const Card = styled('div')(joinedRows(radius.field, radius.joint))
const Row = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px 16px',
  minHeight: 64,
  padding: '14px 16px 14px 18px',
  background: role('paper'),
  '& > .text': { flex: '1 1 200px', minWidth: 0 },
  '& > .text > p': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, color: role('on-surface'), overflowWrap: 'anywhere' },
  '& > .text > small': { display: 'block', marginTop: 2, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere' },
  '& > .actions': { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
})
const Box = styled('div')({
  padding: '16px 18px',
  borderRadius: radius.field,
  background: role('surface-container-low'),
  color: role('on-surface'),
  '& > :is(h3, h4)': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, marginBottom: 6 },
  '& > p': { fontSize: typeSize.caption, lineHeight: '21px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere' },
})
const Steps = styled('ol')({
  margin: '12px 0 0',
  paddingLeft: 20,
  display: 'grid',
  gap: 8,
  listStyle: 'decimal',
  '& > li': { fontSize: typeSize.bodySmall, lineHeight: '22px', color: role('on-surface'), textWrap: 'pretty', overflowWrap: 'anywhere' },
})
const SyncList = styled('dl')({
  margin: '12px 0 0',
  display: 'grid',
  gap: 10,
  '& > div': { padding: '10px 12px', borderRadius: radius.row, background: role('paper') },
  '& dt': { fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant'), fontWeight: 500 },
  '& dd': { margin: '2px 0 0', fontSize: typeSize.bodySmall, lineHeight: '21px', color: role('on-surface'), overflowWrap: 'anywhere' },
  '& dd[data-bad]': { color: role('error'), fontWeight: 500 },
})
const ActionBar = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 })
const QuietBanner = styled('div')({
  padding: '12px 16px',
  borderRadius: radius.field,
  background: role('secondary-container'),
  color: role('on-secondary-container'),
  fontSize: typeSize.caption,
  lineHeight: '20px',
  textWrap: 'pretty',
})

export function BrowserGuideSteps({ guide, heading = 'h4' }: { guide: ReturnType<typeof usePwa>['guide']; heading?: 'h3' | 'h4' }) {
  const { t } = useTranslation('pwa')
  const Heading = heading
  return (
    <Box data-testid={ids.pwa.guideSteps} data-id={guide}>
      <Heading>{t(`guide.${guide}.title`)}</Heading>
      <p>{t(`guide.${guide}.summary`)}</p>
      <Steps>
        <li>{t(`guide.${guide}.stepOne`)}</li>
        <li>{t(`guide.${guide}.stepTwo`)}</li>
        <li>{t(`guide.${guide}.stepThree`)}</li>
        <li>{t(`guide.${guide}.stepFour`)}</li>
      </Steps>
    </Box>
  )
}

export function SafariSyncReview({ onOpenAccount, onOpenCloud, onOpenJobs, onDismissDialog, heading = 'h4' }: Pick<PwaPanelActions, 'onOpenAccount' | 'onOpenCloud' | 'onOpenJobs' | 'onDismissDialog' | 'heading'>) {
  const { t } = useTranslation('pwa')
  const { readiness, email } = useSyncReadiness()
  const recordsBad = readiness.records === 'expired' || readiness.records === 'failed'
  const uploadsBad = readiness.uploads === 'expired' || readiness.uploads === 'full' || readiness.uploads === 'failed'
  const Heading = heading

  const openAndLeave = (action?: () => void) => {
    onDismissDialog?.()
    action?.()
  }

  return (
    <Box data-testid={ids.pwa.syncPanel} data-state={readiness.confirmedComplete ? 'ready' : readiness.records}>
      {!email ? (
        <>
          <Heading>{t('safariSync.guestTitle')}</Heading>
          <p>{t('safariSync.guestBody')}</p>
          <p style={{ marginTop: 8 }}>{t('safariSync.mergeNote')}</p>
          <ActionBar>
            <Button testId={ids.pwa.syncSignIn} variant="tonal" onClick={() => openAndLeave(() => accountDialog.open({ at: 'signIn' }))}>
              {t('action.signIn')}
            </Button>
            {onDismissDialog && (
              <Button testId={ids.pwa.importContinue} onClick={onDismissDialog}>
                {t('action.continueSafari')}
              </Button>
            )}
          </ActionBar>
        </>
      ) : (
        <>
          <Heading>{t('safariSync.guestTitle')}</Heading>
          <SyncList>
            <div data-testid={ids.pwa.syncRecords} data-state={readiness.records}>
              <dt>{t('safariSync.recordsLabel')}</dt>
              <dd data-bad={recordsBad ? '' : undefined}>{t(`safariSync.records.${readiness.records}`)}</dd>
            </div>
            <div data-testid={ids.pwa.syncUploads} data-state={readiness.uploads}>
              <dt>{t('safariSync.uploadsLabel')}</dt>
              <dd data-bad={uploadsBad ? '' : undefined}>{t(`safariSync.uploads.${readiness.uploads}`)}</dd>
            </div>
          </SyncList>
          <p style={{ marginTop: 10 }}>{readiness.confirmedComplete ? t('safariSync.readyHint') : t('safariSync.checkHint')}</p>
          <ActionBar>
            {readiness.records === 'expired' ? (
              <Button testId={ids.pwa.syncSignIn} variant="filled" onClick={() => openAndLeave(() => accountDialog.open({ at: 'signIn', email }))}>
                {t('action.signInAgain')}
              </Button>
            ) : (
              <Button testId={ids.pwa.syncNow} variant="tonal" disabled={readiness.records === 'working'} onClick={() => void syncNow()}>
                {t('action.syncNow')}
              </Button>
            )}
            {onOpenAccount && (
              <Button testId={ids.pwa.syncAccount} onClick={() => openAndLeave(onOpenAccount)}>
                {t('action.checkSync')}
              </Button>
            )}
            {onOpenCloud && readiness.showCloudAction && (
              <Button testId={ids.pwa.syncCloud} onClick={() => openAndLeave(onOpenCloud)}>
                {t('action.openCloud')}
              </Button>
            )}
            {onOpenJobs && readiness.showJobsAction && (
              <Button testId={ids.pwa.syncJobs} onClick={() => openAndLeave(onOpenJobs)}>
                {t('action.openJobs')}
              </Button>
            )}
          </ActionBar>
        </>
      )}
    </Box>
  )
}

/** 设置的“界面”页、手机设置子页和安装弹窗共用的安装与离线内容 */
export function PwaSettingsPanel({ onOpenAccount, onOpenCloud, onOpenJobs, onDismissDialog, defaultShowSteps = false, defaultShowSync = false, heading = 'h4' }: PwaPanelActions) {
  const { t } = useTranslation('pwa')
  const state = usePwa()
  const controller = usePwaController()
  const { hasPersonal, email } = useSyncReadiness()
  const [stepsOpen, setStepsOpen] = useState(defaultShowSteps)
  const [syncOpen, setSyncOpen] = useState(defaultShowSync)
  const stepsTrigger = useRef<HTMLButtonElement>(null)
  const showInvite = canShowInstallInvite(state)
  const isSafariContext = (state.guide === 'ios-safari' || state.guide === 'ios-other' || state.guide === 'mac-safari') && !state.standalone

  const handleStepsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !stepsOpen || defaultShowSteps) return
    event.preventDefault()
    event.stopPropagation()
    setStepsOpen(false)
    stepsTrigger.current?.focus()
  }

  const installTitle = state.standalone ? t('status.standaloneTitle') : state.installed ? t('status.installedTitle') : state.canPrompt ? t('status.readyPromptTitle') : t('status.manualTitle')
  const installHint = state.standalone ? t('status.standaloneHint') : state.installed ? t('status.installedHint') : state.promptOutcome === 'dismissed' ? t('status.promptCancelled') : state.canPrompt ? t('status.readyPromptHint') : t('status.manualHint')

  return (
    <Stack onKeyDown={handleStepsKeyDown}>
      {!state.secureContext && !state.nativeShell && <QuietBanner role="status">{t('status.insecureNotice')}</QuietBanner>}
      <Card>
        {!state.nativeShell && (
          <Row>
            <div className="text">
              <p>{installTitle}</p>
              <small>{installHint}</small>
            </div>
            {showInvite && (
              <div className="actions">
                {state.canPrompt && (
                  <Button testId={ids.pwa.installButton} variant="tonal" busy={state.prompting} onClick={() => void controller.triggerInstall()}>
                    {t('action.install')}
                  </Button>
                )}
                {!defaultShowSteps && (
                  <Button ref={stepsTrigger} testId={ids.pwa.howToButton} aria-expanded={stepsOpen} onClick={() => setStepsOpen((open) => !open)}>
                    {stepsOpen ? t('action.hideSteps') : t('action.howTo')}
                  </Button>
                )}
              </div>
            )}
          </Row>
        )}
        <Row data-testid={ids.pwa.offlineStatus} data-state={state.offlineStatus}>
          <div className="text">
            <p>{t('status.offlineTitle')}</p>
            <small>{t(`status.offline.${state.offlineStatus}`)}</small>
          </div>
          {state.offlineStatus === 'failed' && (
            <div className="actions">
              <Button testId={ids.pwa.offlineRetry} variant="tonal" onClick={() => void controller.retryOffline()}>
                {t('action.retryOffline')}
              </Button>
            </div>
          )}
        </Row>
      </Card>

      {state.updateReady && (
        <QuietBanner role="status" data-testid={ids.pwa.updateNotice}>
          {t('status.updateReady')}
        </QuietBanner>
      )}

      {showInvite && stepsOpen && <BrowserGuideSteps guide={state.guide} heading={heading} />}

      {isSafariContext &&
        (hasPersonal || email || syncOpen) &&
        (!syncOpen && !defaultShowSync ? (
          <ActionBar style={{ marginTop: 0 }}>
            <Button testId={ids.pwa.importSyncToggle} variant="tonal" aria-expanded={false} onClick={() => setSyncOpen(true)}>
              {email ? t('action.checkSync') : t('action.viewSync')}
            </Button>
          </ActionBar>
        ) : (
          <SafariSyncReview heading={heading} onOpenAccount={onOpenAccount} onOpenCloud={onOpenCloud} onOpenJobs={onOpenJobs} onDismissDialog={onDismissDialog} />
        ))}

      <FootNote>{t('status.offlinePrepTip')}</FootNote>
    </Stack>
  )
}
