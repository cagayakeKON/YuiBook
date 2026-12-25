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
import { diagnostics } from '../../diagnostics.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { chosenModel, modelName, USES } from '../../engine/models.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { type Pane, PaneDialog, toast } from '../../ui/index.ts'
import { AccountSettings } from './AccountSettings.tsx'
import { AppSettings } from './AppSettings.tsx'
import { CloudSettings } from './CloudSettings.tsx'
import { Diagnostics } from './Diagnostics.tsx'
import { KeySettings } from './KeySettings.tsx'
import { LookSettings } from './LookSettings.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import { PeopleSettings } from './PeopleSettings.tsx'
import { isPhoneDevice } from './phone/device.ts'
import { PhoneSettingsPage } from './phone/PhoneSettingsPage.tsx'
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
  if (page && isPhoneDevice()) return <PhoneSettingsPage open={open} />
  return <PaneSettingsContent open={open} page={page} onClose={onClose} />
}

function PaneSettingsContent({ open, page = false, onClose }: { open: boolean; page?: boolean; onClose(): void }) {
  const { t, i18n } = useTranslation(['settings', 'account', 'apps', 'common'])
  const { section, picking, tidying, managing } = useSettingsView()
  const here = useAccount((s) => s.here)
  const alert = useSettingsAlert(page)
  const usage = useUsage(open)
  const cost = usage.failed ? t('usage.readFailed') : usage.spent === null ? (usage.rows ? t('summary.unused') : '') : t('summary.month', { cost: usage.spent })
  const native = useNativeLang()
  const explanation = nativeLanguages.find((l) => l.code === native)?.label ?? native
  const { theme, models } = useSettings()
  const keys = { openrouter: useStore(openrouter.connection, keyStatus), deepgram: useStore(deepgram.connection, keyStatus) } as const
  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh()
  }, [open])

  const changed = USES.filter((u) => models[u]).length
  const errors = open ? diagnostics.summary().errors : 0
  const panes: Pane<Section>[] = [
    {
      id: 'look',
      icon: 'sun',
      title: t('section.look'),
      summary: [
        { text: t('summary.language', { language: uiLanguages.find((l) => l.code === i18n.language)?.name ?? i18n.language }) },
        { text: t('summary.explain', { language: explanation }) },
        { text: theme === 'system' ? t('followSystem') : t(theme) },
      ],
    },
    {
      id: 'account',
      icon: 'user',
      title: t('account:title'),
      summary: [here ? (alert ? { text: alert, bad: true } : { text: here.email.replace(/^([^@]{3})[^@]{3,}(@.*)$/, '$1…$2') }) : { text: t('account:none') }],
    },
    {
      id: 'models',
      icon: 'spark',
      title: t('section.models'),
      summary: [
        { text: modelName(chosenModel('text', models), t('models.system')) },
        { text: changed ? t('summary.changed', { count: changed }) : t('summary.defaults') },
      ],
    },
    {
      id: 'keys',
      icon: 'key',
      title: t('section.keys'),
      summary: (['openrouter', 'deepgram'] as const).map((s) => ({
        text: `${NAMES[s]} ${t(`keys.state.${keys[s]}`)}`,
        bad: keys[s] === 'replace' || keys[s] === 'storage',
      })),
    },
    { id: 'usage', icon: 'chart', title: t('section.usage'), summary: [{ text: cost, bad: usage.failed }] },
    {
      id: 'diagnostics',
      icon: 'save',
      title: t('common:diagnostics.title'),
      summary: [errors ? { text: t('logs.errors', { count: errors }), bad: true } : { text: t('logs.none') }],
    },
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
    diagnostics: <Diagnostics />,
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
