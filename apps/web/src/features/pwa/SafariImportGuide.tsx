import { styled } from '@mui/material/styles'
import { type KeyboardEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button } from '../../ui/index.ts'
import { BrowserGuideSteps, SafariSyncReview } from './InstallContent.tsx'
import { usePwa, usePwaController, useSyncReadiness } from './usePwa.ts'

const Panel = styled('section')({
  marginTop: 14,
  padding: '14px 16px',
  borderRadius: radius.field,
  background: role('surface-container'),
  color: role('on-surface'),
  '& > h3': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  '& > p': { marginTop: 4, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere' },
})
const Actions = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 })
const Details = styled('div')({ marginTop: 12, display: 'grid', gap: 10 })

export interface SafariImportGuideProps {
  /** 已经选了文件或写了草稿，说明切换入口后要重新选文件 */
  hasDraft: boolean
  /** 用户选择继续在 Safari 导入后恢复焦点到导入主操作 */
  onContinue?(): void
  onOpenAccount?(): void
  onOpenCloud?(): void
  onOpenJobs?(): void
}

/**
 * Safari 首次导入前的一次性可关闭引导。
 * 放在共享导入窗口内，展开或收起帮助保留已选文件、粘贴草稿与焦点。
 */
export function SafariImportGuide({ hasDraft, onContinue, onOpenAccount, onOpenCloud, onOpenJobs }: SafariImportGuideProps) {
  const { t } = useTranslation('pwa')
  const state = usePwa()
  const controller = usePwaController()
  const { hasPersonal, email } = useSyncReadiness()
  const [stepsOpen, setStepsOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const stepsTrigger = useRef<HTMLButtonElement>(null)
  const syncTrigger = useRef<HTMLButtonElement>(null)

  if (state.guide !== 'ios-safari' || state.standalone || state.dismissedImportGuide) return null

  const existing = hasPersonal || Boolean(email)
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    if (stepsOpen) {
      event.preventDefault()
      event.stopPropagation()
      setStepsOpen(false)
      stepsTrigger.current?.focus()
    } else if (syncOpen) {
      event.preventDefault()
      event.stopPropagation()
      setSyncOpen(false)
      syncTrigger.current?.focus()
    }
  }

  const dismiss = () => {
    controller.dismissImportGuide()
    onContinue?.()
  }

  return (
    <Panel data-testid={ids.pwa.importGuide} data-state={existing ? 'existing' : 'first'} onKeyDown={handleKeyDown}>
      <h3>{existing ? t('safariImport.existingTitle') : t('safariImport.firstTitle')}</h3>
      <p>{existing ? (email ? t('safariImport.existingSignedBody') : t('safariImport.existingGuestBody')) : t('safariImport.firstBody')}</p>
      {hasDraft && <p>{t('safariImport.reselectNote')}</p>}
      <Actions>
        {existing ? (
          <Button ref={syncTrigger} testId={ids.pwa.importSyncToggle} variant="tonal" aria-expanded={syncOpen} onClick={() => setSyncOpen((open) => !open)}>
            {syncOpen ? t('action.hideSteps') : email ? t('action.checkSync') : t('action.viewSync')}
          </Button>
        ) : null}
        <Button ref={stepsTrigger} testId={ids.pwa.importStepsToggle} variant={existing ? 'text' : 'tonal'} aria-expanded={stepsOpen} onClick={() => setStepsOpen((open) => !open)}>
          {stepsOpen ? t('action.hideSteps') : t('action.viewSteps')}
        </Button>
        <Button testId={ids.pwa.importContinue} onClick={dismiss}>
          {existing ? t('action.continueSafari') : t('action.continueSafariImport')}
        </Button>
      </Actions>
      {(stepsOpen || syncOpen) && (
        <Details>
          {syncOpen && <SafariSyncReview heading="h4" onOpenAccount={onOpenAccount} onOpenCloud={onOpenCloud} onOpenJobs={onOpenJobs} />}
          {stepsOpen && <BrowserGuideSteps guide={state.guide} heading="h4" />}
          {!hasDraft && <p>{t('safariImport.reselectNote')}</p>}
        </Details>
      )}
    </Panel>
  )
}
