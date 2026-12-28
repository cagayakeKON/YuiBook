import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type ModelUse, setSettings, useSettings } from '../../../data/index.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { USES } from '../../../engine/models.ts'
import { openrouter } from '../../../engine/openrouter/index.ts'
import { ids } from '../../../testids.ts'
import { SHEET_LEAVE } from '../../../theme/index.ts'
import { Leaving, toast, useBackLayers, useToastOpen, useTurnPage } from '../../../ui/index.ts'
import { UpdatePanel } from '../../pwa/index.ts'
import { AccountSettings } from '../AccountSettings.tsx'
import { AppSettings } from '../AppSettings.tsx'
import { CloudSettings } from '../CloudSettings.tsx'
import { Diagnostics } from '../Diagnostics.tsx'
import { KeySettings } from '../KeySettings.tsx'
import { ModelPicker } from '../ModelPicker.tsx'
import { PeopleSettings } from '../PeopleSettings.tsx'
import { PwaDetails, PwaLink } from '../PwaSettings.tsx'
import { StoredContent } from '../StoredContent.tsx'
import { closeKeyShortcut, manage, openPwaSettings, pickModel, type Section, shortcutView, showSection, tidyStored, useSettingsView } from '../store.ts'
import { UsageSettings } from '../UsageSettings.tsx'
import { useUsage } from '../useUsage.ts'
import { WindowsSettings } from '../WindowsSettings.tsx'
import { PhoneIcon } from './icons.tsx'
import { type AiGroup, PhoneAiSettings } from './PhoneAiSettings.tsx'
import { PhoneHearSheet } from './PhoneAiSheets.tsx'
import { PhoneSettingsHome } from './PhoneSettingsHome.tsx'
import { HeaderAction, HeaderBack, HiddenPageTitle, HomeTitle, PhoneHeader, PhoneMain, PhoneRoot, SubTitle } from './styles.ts'

export function PhoneSettingsPage({ open, onOpenJobs, shortcut = false }: { open: boolean; onOpenJobs?(): void; shortcut?: boolean }) {
  const { t } = useTranslation(['settings', 'account', 'apps', 'common', 'pwa'])
  const titleId = useId()
  const withToast = useToastOpen()
  const { section, picking, tidying, pwaOpen, managing } = useSettingsView((s) => (shortcut ? shortcutView : s))
  const { models } = useSettings()
  const usage = useUsage(open && !shortcut)

  const [aiGroup, setAiGroup] = useState<AiGroup | null>('text')
  const [fromAi, setFromAi] = useState(false)

  const mainRef = useRef<HTMLElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const aiScrollRef = useRef(0)
  const homeScrollRef = useRef(0)
  const aiFocusRef = useRef<string | null>(null)
  const homeFocusRef = useRef<string | null>(null)

  const visitingKeys = section === 'keys'
  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh(visitingKeys ? 'keys' : 'initial')
  }, [open, visitingKeys])

  // 再点底栏“设置”或回到首页时，清理局部弹层和展开状态
  useEffect(() => {
    if (section === null && !tidying && !pwaOpen) {
      setFromAi(false)
      setAiGroup('text')
      aiScrollRef.current = 0
      aiFocusRef.current = null
    }
  }, [section, tidying, pwaOpen])

  const effectiveSection = section === 'look' ? null : section
  const fullPicking = picking && picking !== 'hear' ? picking : null
  const hearSheetOpen = picking === 'hear' && effectiveSection === 'models'

  const restoreFocusTo = useCallback((attr: string, value: string | null) => {
    if (!value) return false
    const target = mainRef.current?.querySelector<HTMLElement>(`[${attr}="${value}"]`)
    if (!target) return false
    target.focus({ preventScroll: true })
    return true
  }, [])

  const closeHearSheet = () => {
    pickModel(null)
    requestAnimationFrame(() => restoreFocusTo('data-return', aiFocusRef.current))
  }

  const backAction = (): (() => void) | undefined => {
    if (shortcut) return closeKeyShortcut
    if (hearSheetOpen) return closeHearSheet
    if (fullPicking) return () => pickModel(null)
    if (pwaOpen) return () => openPwaSettings(false)
    if (tidying) return () => tidyStored(false)
    if (managing) return () => manage(null)
    if (effectiveSection === 'usage') {
      return () => {
        if (fromAi) {
          setFromAi(false)
          showSection('models')
        } else {
          showSection(null)
        }
      }
    }
    if (effectiveSection !== null) return () => showSection(null)
    return undefined
  }

  const onBack = backAction()

  const layerCount = !open ? 0 : (effectiveSection !== null ? 1 : 0) + (fromAi && effectiveSection === 'usage' ? 1 : 0) + (tidying ? 1 : 0) + (pwaOpen ? 1 : 0) + (managing ? 1 : 0) + (picking ? 1 : 0)

  useBackLayers(layerCount, () => onBack?.())

  // 视图层级标识（不包括覆盖在 AI 设置上的轻浮层，保持 AI 设置本身不卸载）
  const viewKey = fullPicking ? `pick:${fullPicking}` : pwaOpen ? 'pwa' : tidying ? `stored:${effectiveSection ?? 'home'}` : managing ? `manage:${managing}` : (effectiveSection ?? 'home')
  const prevViewRef = useRef(viewKey)
  const headerRef = useRef<HTMLElement>(null)
  useTurnPage(viewKey, layerCount - (picking === 'hear' ? 1 : 0), () => [headerRef.current, mainRef.current])

  useLayoutEffect(() => {
    const prev = prevViewRef.current
    prevViewRef.current = viewKey
    if (prev === viewKey) return
    const scroller = mainRef.current
    if (!scroller) return

    if (viewKey === 'models' && (prev.startsWith('pick:') || prev === 'usage')) {
      scroller.scrollTop = aiScrollRef.current
      if (!restoreFocusTo('data-return', aiFocusRef.current)) backRef.current?.focus({ preventScroll: true })
      return
    }
    if (restoreFocusTo('data-return', prev)) {
      document.activeElement?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (viewKey === 'home') {
      scroller.scrollTop = homeScrollRef.current
      if (!restoreFocusTo('data-id', homeFocusRef.current)) scroller.focus({ preventScroll: true })
      return
    }
    scroller.scrollTop = 0
    backRef.current?.focus({ preventScroll: true })
  }, [viewKey, restoreFocusTo])

  // 展开 AI 用途分组时，如底部超出视口则轻滚补足可见空间
  useEffect(() => {
    const scroller = mainRef.current
    if (!scroller) return
    const target = effectiveSection === 'models' && aiGroup ? scroller.querySelector<HTMLElement>(`[data-id="${aiGroup}"]`)?.parentElement : null
    if (!target) return
    const diff = target.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 12
    if (diff > 0) scroller.scrollTop += diff
  }, [aiGroup, effectiveSection])

  const openSectionFromHome = (next: Section) => {
    homeScrollRef.current = mainRef.current?.scrollTop ?? 0
    homeFocusRef.current = next
    setFromAi(false)
    showSection(next)
  }

  const openSavedFromHome = () => {
    homeScrollRef.current = mainRef.current?.scrollTop ?? 0
    homeFocusRef.current = 'stored'
    setFromAi(false)
    tidyStored(true)
  }

  const pickModelFromAi = (use: ModelUse, returnKey: string) => {
    aiScrollRef.current = mainRef.current?.scrollTop ?? 0
    aiFocusRef.current = returnKey
    pickModel(use)
  }

  const openUsageFromAi = (returnKey: string) => {
    aiScrollRef.current = mainRef.current?.scrollTop ?? 0
    aiFocusRef.current = returnKey
    setFromAi(true)
    showSection('usage')
  }

  const hasChangedModels = USES.some((u) => models[u])
  const resetModels = () => {
    const previous = models
    setSettings({ models: {} })
    toast(t('models.wasReset'), { label: t('common:action.undo'), run: () => setSettings({ models: previous }) })
  }

  const subTitle = (() => {
    if (fullPicking) return t(`models.${fullPicking}.name`)
    if (pwaOpen) return t('pwa:group')
    if (tidying) return t('phone.home.savedTitle')
    if (managing) return managing === 'apps' ? t('apps:title') : t(`account:${managing}.title`)
    if (effectiveSection === 'models') return t('phone.ai.title')
    if (effectiveSection === 'keys') return t('phone.keys.serviceKeys')
    if (effectiveSection === 'usage') return t('phone.home.usageTitle')
    if (effectiveSection === 'account') return t('phone.home.accountTitle')
    if (effectiveSection === 'diagnostics') return t('common:diagnostics.title')
    if (effectiveSection === 'updates') return t('section.updates')
    return null
  })()

  const isSubpage = subTitle !== null
  const showReset = effectiveSection === 'models' && !fullPicking && !tidying && !managing && hasChangedModels

  const body = (() => {
    if (fullPicking) return <ModelPicker key={fullPicking} use={fullPicking} />
    const nested = pwaOpen ? (
      <PwaDetails showSteps onOpenJobs={onOpenJobs} />
    ) : tidying ? (
      <>
        <StoredContent phone />
        <WindowsSettings part="storage" />
        <PwaLink />
      </>
    ) : null
    if (effectiveSection === 'usage')
      return (
        <>
          <UsageSettings usage={usage} active={!nested} />
          {nested}
        </>
      )
    if (nested) return nested
    if (managing) {
      const managed = { apps: <AppSettings phone />, cloud: <CloudSettings />, people: <PeopleSettings /> }
      return managed[managing]
    }
    if (effectiveSection === 'models') return <PhoneAiSettings usage={usage} expanded={aiGroup} onExpanded={setAiGroup} onPickModel={pickModelFromAi} onOpenUsage={openUsageFromAi} />
    if (effectiveSection === 'keys') return <KeySettings phone />
    if (effectiveSection === 'account') return <AccountSettings phone />
    if (effectiveSection === 'diagnostics') return <Diagnostics />
    if (effectiveSection === 'updates') return <UpdatePanel />
    return (
      <>
        <PhoneSettingsHome usage={usage} onOpenSection={openSectionFromHome} onOpenSaved={openSavedFromHome} />
        <WindowsSettings part="app" />
      </>
    )
  })()

  return (
    <PhoneRoot
      data-testid={ids.settings.page}
      data-page=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
        if (onBack) {
          e.preventDefault()
          onBack()
        }
      }}
    >
      <PhoneHeader ref={headerRef} data-sub={isSubpage ? '' : undefined}>
        {isSubpage ? (
          <>
            <HiddenPageTitle>{t('title')}</HiddenPageTitle>
            <HeaderBack ref={backRef} data-testid={ids.settings.back} aria-label={t('common:action.back')} onClick={() => onBack?.()}>
              <PhoneIcon name="back" />
            </HeaderBack>
            <SubTitle id={titleId}>{subTitle}</SubTitle>
            {showReset && (
              <HeaderAction data-testid={ids.settings.modelReset} onClick={resetModels}>
                {t('phone.ai.reset')}
              </HeaderAction>
            )}
          </>
        ) : (
          <HomeTitle id={titleId}>{t('title')}</HomeTitle>
        )}
      </PhoneHeader>
      <PhoneMain ref={mainRef} aria-labelledby={titleId} data-toast={withToast ? '' : undefined} data-settings-detail={isSubpage ? viewKey : undefined} tabIndex={-1}>
        {body}
      </PhoneMain>
      <Leaving time={SHEET_LEAVE}>{hearSheetOpen && <PhoneHearSheet onClose={closeHearSheet} />}</Leaving>
    </PhoneRoot>
  )
}
