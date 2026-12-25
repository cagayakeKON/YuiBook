import useMediaQuery from '@mui/material/useMediaQuery'
import { nativeLanguages } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { useNativeLang, useSettings } from '../../data/index.ts'
import { needsSignIn } from '../../data/sync/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { USES } from '../../engine/models.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { type Pane, PaneDialog, toast } from '../../ui/index.ts'
import { LogDownload } from '../../ui/LogDownload.tsx'
import { AccountSettings } from './AccountSettings.tsx'
import { AppSettings } from './AppSettings.tsx'
import { CloudSettings } from './CloudSettings.tsx'
import { KeySettings } from './KeySettings.tsx'
import { LookSettings } from './LookSettings.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import { PeopleSettings } from './PeopleSettings.tsx'
import { Lead } from './parts.tsx'
import { StoredContent } from './StoredContent.tsx'
import { closeSettings, manage, NAMES, openSettings, openSettingsPage, pickModel, type Section, showSection, tidyStored, useSettingsView } from './store.ts'
import { UsageSettings } from './UsageSettings.tsx'
import { useSettingsAlert } from './useAttention.ts'
import { useUsage } from './useUsage.ts'

const IDS = { page: ids.settings.page, dialog: ids.settings.dialog, pane: ids.settings.section, back: ids.settings.back, close: ids.settings.close }

/** 从阅读、任务等位置进入设置时，保留原画面。登录提醒只在全局监听一次。 */
export function SettingsDialog() {
  const { t } = useTranslation('account')
  const { open, section } = useSettingsView()
  const { here, trouble } = useAccount()
  const expired = !!here && needsSignIn(trouble)
  const warned = useRef(false)
  useEffect(() => {
    if (!expired) warned.current = false
    else if (!warned.current) {
      warned.current = true
      if (!open || section !== 'account')
        toast(t('paused'), {
          label: t('title'),
          run: () => openSettings('account'),
          passing: true,
        })
    }
  }, [expired, open, section, t])
  return open === 'page' ? null : <SettingsContent open={!!open} onClose={closeSettings} />
}

/** 手机底栏的独立页面。分屏变宽或在电脑上直接打开同一地址时，仍用书架上的设置弹窗。 */
export function SettingsPage({ desktop }: { desktop: ReactNode }) {
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true })
  const navigate = useNavigate()
  const active = useSettingsView((s) => s.open === 'page')
  useLayoutEffect(() => {
    openSettingsPage()
    return closeSettings
  }, [])
  return (
    <>
      {!phone && desktop}
      {active && <SettingsContent open page={phone} onClose={() => void navigate(paths.shelf, { replace: true })} />}
    </>
  )
}

function SettingsContent({ open, page = false, onClose }: { open: boolean; page?: boolean; onClose(): void }) {
  const { t, i18n } = useTranslation(['settings', 'account', 'apps', 'common'])
  const { section, picking, tidying, managing } = useSettingsView()
  const here = useAccount((s) => s.here)
  const alert = useSettingsAlert(page)
  const usage = useUsage(open)
  const summary = usage.failed ? t('usage.readFailed') : usage.spent === null ? t('summary.unused') : t('summary.month', { cost: usage.spent })
  const native = useNativeLang()
  const explanation = nativeLanguages.find((l) => l.code === native)?.label ?? native
  const { theme, models } = useSettings()
  const keys = { openrouter: useStore(openrouter.connection, keyStatus), deepgram: useStore(deepgram.connection, keyStatus) } as const
  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh()
  }, [open])

  const on = (['openrouter', 'deepgram'] as const).map((s) => `${NAMES[s]} · ${t(`keys.state.${keys[s]}`)}`)
  const changed = USES.filter((u) => models[u]).length
  const panes: Pane<Section>[] = [
    {
      id: 'look',
      icon: 'sun',
      title: t('section.look'),
      summary: t(`summary.look.${theme}`, { explanation, language: uiLanguages.find((l) => l.code === i18n.language)?.name ?? i18n.language }),
    },
    {
      id: 'account',
      icon: 'user',
      title: t('account:title'),
      summary: !here ? t('account:none') : (alert ?? here.email.replace(/^([^@]{3})[^@]{3,}(@.*)$/, '$1…$2')),
    },
    { id: 'models', icon: 'spark', title: t('section.models'), summary: changed ? t('summary.changed', { count: changed }) : t('summary.defaults') },
    { id: 'keys', icon: 'key', title: t('section.keys'), summary: on.join(' · ') },
    { id: 'usage', icon: 'chart', title: t('section.usage'), summary },
    { id: 'diagnostics', icon: 'save', title: t('common:diagnostics.title'), summary: t('common:diagnostics.summary') },
  ]
  const subpage = () => {
    if (picking) return { title: t(`models.${picking}.name`), onBack: () => pickModel(null), body: <ModelPicker key={picking} use={picking} /> }
    if (tidying) return { title: t('usage.stored.title'), onBack: () => tidyStored(false), body: <StoredContent /> }
    if (!managing) return undefined
    const title = managing === 'apps' ? t('apps:title') : t(`account:${managing}.title`)
    const pages = { apps: <AppSettings />, cloud: <CloudSettings />, people: <PeopleSettings /> }
    return { title, onBack: () => manage(null), body: pages[managing] }
  }
  const inner = subpage()
  const pages = {
    account: <AccountSettings />,
    look: <LookSettings />,
    models: <ModelSettings />,
    keys: <KeySettings />,
    usage: <UsageSettings usage={usage} />,
    diagnostics: (
      <>
        <Lead>{t('common:diagnostics.detail')}</Lead>
        {here && <Lead sx={{ overflowWrap: 'anywhere' }}>{here.email}</Lead>}
        <LogDownload summary />
      </>
    ),
  }
  return (
    <PaneDialog
      page={page}
      testIds={IDS}
      labels={{ back: t('common:action.back'), close: t('common:action.close') }}
      open={open}
      title={t('title')}
      panes={panes}
      pane={section}
      onPane={showSection}
      onClose={onClose}
      inner={inner}
    >
      {(pane) => inner?.body ?? pages[pane]}
    </PaneDialog>
  )
}
