import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type ModelUse, setSettings, useSettings } from '../../../data/index.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { USES } from '../../../engine/models.ts'
import { openrouter } from '../../../engine/openrouter/index.ts'
import { ids } from '../../../testids.ts'
import { toast, useBackLayers, useToastOpen } from '../../../ui/index.ts'
import { PwaSettingsPanel } from '../../pwa/index.ts'
import { AccountSettings } from '../AccountSettings.tsx'
import { AppSettings } from '../AppSettings.tsx'
import { CloudSettings } from '../CloudSettings.tsx'
import { Diagnostics } from '../Diagnostics.tsx'
import { KeySettings } from '../KeySettings.tsx'
import { ModelPicker } from '../ModelPicker.tsx'
import { PeopleSettings } from '../PeopleSettings.tsx'
import { StoredContent } from '../StoredContent.tsx'
import { manage, openPwaSettings, pickModel, type Section, showSection, tidyStored, useSettingsView } from '../store.ts'
import { UsageSettings } from '../UsageSettings.tsx'
import { useUsage } from '../useUsage.ts'
import { PhoneIcon } from './icons.tsx'
import { type AiGroup, PhoneAiSettings } from './PhoneAiSettings.tsx'
import { PhoneHearSheet, PhoneKeySheet, type ProviderId } from './PhoneAiSheets.tsx'
import { type InlinePicker, PhoneSettingsHome } from './PhoneSettingsHome.tsx'
import { HeaderAction, HeaderBack, HiddenPageTitle, HomeTitle, PhoneHeader, PhoneMain, PhoneRoot, SubpageBody, SubTitle, SyncImpactNote } from './styles.ts'

export function PhoneSettingsPage({ open, onOpenJobs }: { open: boolean; onOpenJobs?(): void }) {
  const { t } = useTranslation(['settings', 'account', 'apps', 'common', 'pwa'])
  const titleId = useId()
  const withToast = useToastOpen()
  const { section, picking, tidying, pwaOpen, managing } = useSettingsView()
  const { models } = useSettings()
  const usage = useUsage(open)

  const [inlinePicker, setInlinePicker] = useState<InlinePicker>(null)
  const [aiGroup, setAiGroup] = useState<AiGroup | null>('text')
  const [fromAi, setFromAi] = useState(false)
  const [keySheet, setKeySheet] = useState<ProviderId | null>(null)

  const mainRef = useRef<HTMLElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const aiScrollRef = useRef(0)
  const homeScrollRef = useRef(0)
  const aiFocusRef = useRef<string | null>(null)
  const homeFocusRef = useRef<string | null>(null)

  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh()
  }, [open])

  // 再点底栏“设置”或回到首页时，清理局部弹层和展开状态
  useEffect(() => {
    if (section === null && !tidying && !pwaOpen) {
      setKeySheet(null)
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

  const closeKeySheet = () => {
    setKeySheet(null)
    requestAnimationFrame(() => restoreFocusTo('data-return', aiFocusRef.current))
  }

  const backAction = (): (() => void) | undefined => {
    if (keySheet) return closeKeySheet
    if (hearSheetOpen) return closeHearSheet
    if (fullPicking) return () => pickModel(null)
    if (tidying) return () => tidyStored(false)
    if (pwaOpen) return () => openPwaSettings(false)
    if (managing) return () => manage(null)
    if (effectiveSection === 'keys' || effectiveSection === 'usage') {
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

  const layerCount = !open ? 0 : (effectiveSection !== null ? 1 : 0) + (fromAi && (effectiveSection === 'keys' || effectiveSection === 'usage') ? 1 : 0) + (tidying ? 1 : 0) + (pwaOpen ? 1 : 0) + (managing ? 1 : 0) + (picking ? 1 : 0) + (keySheet ? 1 : 0)

  useBackLayers(layerCount, () => onBack?.())

  // 视图层级标识（不包括覆盖在 AI 设置上的轻浮层，保持 AI 设置本身不卸载）
  const viewKey = fullPicking ? `pick:${fullPicking}` : tidying ? `stored:${effectiveSection ?? 'home'}` : pwaOpen ? 'pwa' : managing ? `manage:${managing}` : (effectiveSection ?? 'home')
  const prevViewRef = useRef(viewKey)

  useLayoutEffect(() => {
    const prev = prevViewRef.current
    prevViewRef.current = viewKey
    if (prev === viewKey) return
    const scroller = mainRef.current
    if (!scroller) return

    if (viewKey === 'models' && (prev.startsWith('pick:') || prev === 'keys' || prev === 'usage')) {
      scroller.scrollTop = aiScrollRef.current
      if (!restoreFocusTo('data-return', aiFocusRef.current)) backRef.current?.focus({ preventScroll: true })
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

  // 展开行内语言选择或 AI 用途卡时，如底部超出视口则轻滚补足可见空间
  useEffect(() => {
    const scroller = mainRef.current
    if (!scroller) return
    const target = inlinePicker ? scroller.querySelector<HTMLElement>('[data-inline]') : effectiveSection === 'models' && aiGroup ? scroller.querySelector<HTMLElement>(`[data-id="${aiGroup}"]`)?.parentElement : null
    if (!target) return
    const diff = target.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 12
    if (diff > 0) scroller.scrollTop += diff
  }, [inlinePicker, aiGroup, effectiveSection])

  const openSectionFromHome = (next: Section) => {
    homeScrollRef.current = mainRef.current?.scrollTop ?? 0
    homeFocusRef.current = next
    setInlinePicker(null)
    setFromAi(false)
    showSection(next)
  }

  const openSavedFromHome = () => {
    homeScrollRef.current = mainRef.current?.scrollTop ?? 0
    homeFocusRef.current = 'stored'
    setInlinePicker(null)
    setFromAi(false)
    tidyStored(true)
  }

  const openPwaFromHome = () => {
    homeScrollRef.current = mainRef.current?.scrollTop ?? 0
    homeFocusRef.current = 'pwa'
    setInlinePicker(null)
    setFromAi(false)
    openPwaSettings(true)
  }

  const pickModelFromAi = (use: ModelUse, returnKey: string) => {
    aiScrollRef.current = mainRef.current?.scrollTop ?? 0
    aiFocusRef.current = returnKey
    pickModel(use)
  }

  const openProviderFromAi = (service: ProviderId, returnKey: string) => {
    aiScrollRef.current = mainRef.current?.scrollTop ?? 0
    aiFocusRef.current = returnKey
    setKeySheet(service)
  }

  const openKeysFromAi = (returnKey: string) => {
    aiScrollRef.current = mainRef.current?.scrollTop ?? 0
    aiFocusRef.current = returnKey
    setFromAi(true)
    showSection('keys')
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
    if (tidying) return effectiveSection === null ? t('phone.home.savedTitle') : t('usage.stored.title')
    if (pwaOpen) return t('pwa:group')
    if (managing) return managing === 'apps' ? t('apps:title') : t(`account:${managing}.title`)
    if (effectiveSection === 'models') return t('phone.ai.title')
    if (effectiveSection === 'keys') return t('phone.keys.serviceKeys')
    if (effectiveSection === 'usage') return t('phone.home.usageTitle')
    if (effectiveSection === 'account') return t('phone.home.accountTitle')
    if (effectiveSection === 'diagnostics') return t('common:diagnostics.title')
    return null
  })()

  const isSubpage = subTitle !== null
  const showReset = effectiveSection === 'models' && !fullPicking && !tidying && !managing && hasChangedModels

  const body = (() => {
    if (fullPicking) {
      return (
        <SubpageBody>
          <ModelPicker key={fullPicking} use={fullPicking} />
        </SubpageBody>
      )
    }
    if (tidying) {
      return (
        <SubpageBody>
          <SyncImpactNote>{t('phone.saved.syncNotice')}</SyncImpactNote>
          <StoredContent />
        </SubpageBody>
      )
    }
    if (pwaOpen) {
      return (
        <SubpageBody>
          <PwaSettingsPanel
            defaultShowSteps
            heading="h3"
            onOpenAccount={() => showSection('account')}
            onOpenCloud={() => {
              showSection('account')
              manage('cloud')
            }}
            onOpenJobs={onOpenJobs}
          />
        </SubpageBody>
      )
    }
    if (managing) {
      const managed = { apps: <AppSettings />, cloud: <CloudSettings />, people: <PeopleSettings /> }
      return <SubpageBody>{managed[managing]}</SubpageBody>
    }
    if (effectiveSection === 'models') {
      return <PhoneAiSettings usage={usage} expanded={aiGroup} onExpanded={setAiGroup} onPickModel={pickModelFromAi} onOpenProvider={openProviderFromAi} onOpenKeys={openKeysFromAi} onOpenUsage={openUsageFromAi} />
    }
    if (effectiveSection === 'keys')
      return (
        <SubpageBody>
          <KeySettings />
        </SubpageBody>
      )
    if (effectiveSection === 'usage')
      return (
        <SubpageBody>
          <UsageSettings usage={usage} />
        </SubpageBody>
      )
    if (effectiveSection === 'account')
      return (
        <SubpageBody>
          <AccountSettings />
        </SubpageBody>
      )
    if (effectiveSection === 'diagnostics')
      return (
        <SubpageBody>
          <Diagnostics />
        </SubpageBody>
      )
    return <PhoneSettingsHome usage={usage} inlinePicker={inlinePicker} onInlinePicker={setInlinePicker} onOpenSection={openSectionFromHome} onOpenSaved={openSavedFromHome} onOpenPwa={openPwaFromHome} />
  })()

  return (
    <PhoneRoot
      data-testid={ids.settings.page}
      data-page=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
        if (inlinePicker && !isSubpage) {
          e.preventDefault()
          setInlinePicker(null)
          return
        }
        if (onBack) {
          e.preventDefault()
          onBack()
        }
      }}
    >
      <PhoneHeader data-sub={isSubpage ? '' : undefined}>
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
      <PhoneMain ref={mainRef} aria-labelledby={titleId} data-toast={withToast ? '' : undefined} data-enter={isSubpage ? '' : undefined} tabIndex={-1}>
        {body}
      </PhoneMain>
      {hearSheetOpen && <PhoneHearSheet onClose={closeHearSheet} />}
      {keySheet && <PhoneKeySheet id={keySheet} onClose={closeKeySheet} />}
    </PhoneRoot>
  )
}
