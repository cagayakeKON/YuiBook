import useMediaQuery from '@mui/material/useMediaQuery'
import { nativeLanguages } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { useNativeLang, useSettings } from '../../data/index.ts'
import { needsSignIn } from '../../data/sync/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { chosenModel, modelName, USES } from '../../engine/models.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { type Pane, PaneDialog, toast } from '../../ui/index.ts'
import { UpdatePanel } from '../pwa/index.ts'
import { AccountSettings } from './AccountSettings.tsx'
import { AppSettings } from './AppSettings.tsx'
import { CloudSettings } from './CloudSettings.tsx'
import { DesktopSettings } from './DesktopSettings.tsx'
import { Diagnostics, useLogStatus } from './Diagnostics.tsx'
import { KeySettings } from './KeySettings.tsx'
import { LookSettings } from './LookSettings.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import { PeopleSettings } from './PeopleSettings.tsx'
import { PwaDetails } from './PwaSettings.tsx'
import { PhoneSettingsPage } from './phone/PhoneSettingsPage.tsx'
import { StoredContent } from './StoredContent.tsx'
import {
  closeSettings,
  manage,
  NAMES,
  openPwaSettings,
  openSettings,
  openSettingsPage,
  pickModel,
  type Section,
  showSection,
  tidyStored,
  useSettingsView,
} from './store.ts'
import { useThemeColorLabel } from './ThemeColorPicker.tsx'
import { UsageSettings } from './UsageSettings.tsx'
import { useSettingsAlert } from './useAttention.ts'
import { useUsage } from './useUsage.ts'
import { WindowsSettings } from './WindowsSettings.tsx'

const IDS = { dialog: ids.settings.dialog, pane: ids.settings.section, back: ids.settings.back, close: ids.settings.close }

// 与侧栏和底栏的切换共用 sm 断点，不根据浏览器的设备标识判断。
const useNarrowSettings = () => useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true })

/** 从阅读、任务等位置进入设置时，保留原画面。登录提醒只在全局监听一次。 */
export function SettingsDialog({ onOpenJobs }: { onOpenJobs?(): void } = {}) {
  const { t } = useTranslation('account')
  const narrow = useNarrowSettings()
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
  if (open === 'rail' && narrow) return <MoveToSettingsPage />
  return open === 'page' ? null : <PaneSettingsContent open={!!open} onClose={closeSettings} onOpenJobs={onOpenJobs} />
}

/** 从书架安装提示打开后缩窄窗口，把设置交给底栏，记住原来所在的栏目。 */
function MoveToSettingsPage() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const moved = useRef(false)
  useEffect(() => {
    // 同一次缩窗只入栈一次，避免开发模式重复执行时多出一层返回。
    if (moved.current || pathname === paths.settings) return
    moved.current = true
    void navigate(paths.settings, { state: { settingsFrom: pathname } })
  }, [navigate, pathname])
  return null
}

/** 两个布局共用路由和设置状态，跨过断点时继续当前分类。 */
export function SettingsPage({ onOpenJobs }: { onOpenJobs?(): void }) {
  const narrow = useNarrowSettings()
  const detail = useSettingsDetail(onOpenJobs, !narrow)
  const open = useSettingsView((s) => s.open)
  const resume = useRef(open === 'rail' || open === 'page')
  useLayoutEffect(() => {
    openSettingsPage(resume.current)
    return closeSettings
  }, [])
  if (open !== 'page') return null
  return narrow ? <PhoneSettingsPage open onOpenJobs={onOpenJobs} /> : <DesktopSettings detail={detail} />
}

/** 共用子页，主导航内原位切换，快捷入口留在弹窗。 */
function useSettingsDetail(onOpenJobs?: () => void, desktop = false) {
  const { t } = useTranslation(['settings', 'account', 'apps', 'pwa'])
  const { picking, tidying, pwaOpen, managing } = useSettingsView()

  if (pwaOpen)
    return {
      title: t('pwa:group'),
      onBack: () => openPwaSettings(false),
      body: <PwaDetails dialog={!desktop} showSteps={pwaOpen === 'guide'} onOpenJobs={onOpenJobs} />,
    }
  if (picking) return { title: t(`models.${picking}.name`), onBack: () => pickModel(null), body: <ModelPicker key={picking} use={picking} desktop={desktop} /> }
  if (tidying)
    return {
      title: t('usage.stored.title'),
      onBack: () => tidyStored(false),
      body: (
        <>
          <StoredContent />
          <WindowsSettings part="storage" />
        </>
      ),
    }
  if (!managing) return undefined
  const title = managing === 'apps' ? t('apps:title') : t(`account:${managing}.title`)
  const pages = { apps: <AppSettings />, cloud: <CloudSettings />, people: <PeopleSettings /> }
  return { title, onBack: () => manage(null), body: pages[managing] }
}

function PaneSettingsContent({ open, onClose, onOpenJobs }: { open: boolean; onClose(): void; onOpenJobs?(): void }) {
  const { t, i18n } = useTranslation(['settings', 'account', 'apps', 'common', 'pwa'])
  const { section, pwaOpen } = useSettingsView()
  const here = useAccount((s) => s.here)
  const narrow = useNarrowSettings()
  // 侧栏的红点只说有事，原因写在账号这一行
  const alert = useSettingsAlert(!narrow)
  const usage = useUsage(open)
  const cost = usage.failed ? t('usage.readFailed') : usage.spent === null ? (usage.rows ? t('summary.unused') : '') : t('summary.month', { cost: usage.spent })
  const native = useNativeLang()
  const explanation = nativeLanguages.find((l) => l.code === native)?.label ?? native
  const { theme, themeColor, models } = useSettings()
  const colorLabel = useThemeColorLabel(themeColor)
  const keys = { openrouter: useStore(openrouter.connection, keyStatus), deepgram: useStore(deepgram.connection, keyStatus) } as const
  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh()
  }, [open])

  const changed = USES.filter((u) => models[u]).length
  const logsStatus = useLogStatus(t('logs.none'), open)
  const panes: Pane<Section>[] = [
    {
      id: 'look',
      icon: 'sun',
      title: t('section.look'),
      summary: [
        { text: t('summary.language', { language: uiLanguages.find((l) => l.code === i18n.language)?.name ?? i18n.language }) },
        { text: t('summary.explain', { language: explanation }) },
        { text: theme === 'system' ? t('followSystem') : t(theme) },
        ...(themeColor ? [{ text: colorLabel }] : []),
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
      summary: [{ text: modelName(chosenModel('text', models)) }, { text: changed ? t('summary.changed', { count: changed }) : t('summary.defaults') }],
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
      summary: [logsStatus],
    },
    { id: 'updates', icon: 'retry', title: t('section.updates'), summary: [{ text: t('pwa:update.check') }] },
  ]
  const inner = useSettingsDetail(onOpenJobs)
  const pages = {
    account: <AccountSettings />,
    look: <LookSettings narrow={narrow} />,
    models: <ModelSettings />,
    keys: <KeySettings />,
    usage: <UsageSettings usage={usage} />,
    diagnostics: <Diagnostics />,
    updates: <UpdatePanel />,
  }
  return (
    <PaneDialog
      testIds={IDS}
      labels={{ back: t('common:action.back'), close: t('common:action.close') }}
      open={open}
      title={t('title')}
      panes={panes}
      pane={pwaOpen ? 'look' : section}
      onPane={(next) => (narrow && next === 'keys' ? openSettings('keys', onClose) : showSection(next))}
      onClose={onClose}
      inner={inner}
    >
      {(pane) => inner?.body ?? pages[pane]}
    </PaneDialog>
  )
}
