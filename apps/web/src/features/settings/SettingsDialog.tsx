import { uiLanguages } from '@yuibook/locales'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { useSettings } from '../../data/index.ts'
import { needsSignIn } from '../../data/sync/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { USES } from '../../engine/models.ts'
import { openrouter } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { type Pane, PaneDialog } from '../../ui/index.ts'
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
import { closeSettings, manage, NAMES, pickModel, type Section, showSection, tidyStored, useSettingsView } from './store.ts'
import { UsageSettings } from './UsageSettings.tsx'
import { useUsage } from './useUsage.ts'

const IDS = { dialog: ids.settings.dialog, pane: ids.settings.section, back: ids.settings.back, close: ids.settings.close }

/** 设置：分几类，每一类在左边都写着现在是什么样 */
export function SettingsDialog() {
  const { t, i18n } = useTranslation(['settings', 'account', 'apps', 'common'])
  const { open, section, picking, tidying, managing } = useSettingsView()
  const { here, trouble } = useAccount()
  const usage = useUsage(open)
  const summary = usage.failed ? t('usage.readFailed') : usage.spent === null ? t('summary.unused') : t('summary.month', { cost: usage.spent })
  const { theme, models } = useSettings()
  const keys = { openrouter: useStore(openrouter.connection, (c) => c.state), deepgram: useStore(deepgram.connection, (c) => c.state) }
  useEffect(() => {
    if (open) for (const it of [openrouter, deepgram]) void it.refresh()
  }, [open])

  const on = (['openrouter', 'deepgram'] as const).filter((s) => keys[s] === 'on').map((s) => NAMES[s])
  const changed = USES.filter((u) => models[u]).length
  const panes: Pane<Section>[] = [
    { id: 'account', icon: 'user', title: t('account:title'), summary: !here ? t('account:none') : needsSignIn(trouble) ? t('account:expired') : here.email },
    {
      id: 'look',
      icon: 'sun',
      title: t('section.look'),
      summary: t(`summary.look.${theme}`, { language: uiLanguages.find((l) => l.code === i18n.language)?.name ?? i18n.language }),
    },
    { id: 'models', icon: 'spark', title: t('section.models'), summary: changed ? t('summary.changed', { count: changed }) : t('summary.defaults') },
    { id: 'keys', icon: 'key', title: t('section.keys'), summary: on.length ? t('summary.connected', { list: on }) : t('summary.noKeys') },
    { id: 'usage', icon: 'chart', title: t('section.usage'), summary },
    { id: 'diagnostics', icon: 'download', title: t('common:diagnostics.title'), summary: t('common:diagnostics.summary') },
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
        <LogDownload />
      </>
    ),
  }
  return (
    <PaneDialog
      testIds={IDS}
      labels={{ back: t('common:action.back'), close: t('common:action.close') }}
      open={open}
      title={t('title')}
      panes={panes}
      pane={section}
      onPane={showSection}
      onClose={closeSettings}
      inner={inner}
    >
      {(pane) => inner?.body ?? pages[pane]}
    </PaneDialog>
  )
}
