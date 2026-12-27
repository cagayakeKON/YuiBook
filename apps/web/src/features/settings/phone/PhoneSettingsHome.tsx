import { nativeLanguages } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useAccount } from '../../../data/account.ts'
import { useNativeLang, useSettings } from '../../../data/index.ts'
import { useSync } from '../../../data/sync/index.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { keyStatus, openrouter } from '../../../engine/openrouter/index.ts'
import { ids } from '../../../testids.ts'
import { useBackLayer } from '../../../ui/index.ts'
import { useLogStatus } from '../Diagnostics.tsx'
import { useStored } from '../StoredContent.tsx'
import type { Section } from '../store.ts'
import { useThemeColorDisplay, useThemeColorLabel } from '../ThemeColorPicker.tsx'
import { useSettingsAlert } from '../useAttention.ts'
import type { useUsage } from '../useUsage.ts'
import { type HomeChoice, HomeSheet } from './HomeSheet.tsx'
import { PhoneIcon, type PhoneIconName } from './icons.tsx'
import { GroupLabel, HomeGroup, HomeRow, Swatches } from './styles.ts'

interface HomeProps {
  usage: ReturnType<typeof useUsage>
  onOpenSection(section: Section): void
  onOpenSaved(): void
}

interface RowProps {
  icon: PhoneIconName
  label: string
  testId?: string
  id?: Section | 'stored'
  value?: ReactNode
  bad?: boolean
  connected?: boolean
  expanded?: boolean
  onClick(event: MouseEvent<HTMLButtonElement>): void
}

function Row({ icon, label, testId = ids.settings.section, id, value, bad, connected, expanded, onClick }: RowProps) {
  return (
    <HomeRow data-testid={testId} data-id={id} onClick={onClick} aria-haspopup={expanded === undefined ? undefined : 'dialog'} aria-expanded={expanded}>
      <PhoneIcon name={icon} />
      <span className="content">
        <span>{label}</span>
        {value && (
          <span className="value" data-bad={bad || undefined} data-linked={connected || undefined}>
            {value}
          </span>
        )}
      </span>
      <PhoneIcon name="right" size={15} />
    </HomeRow>
  )
}

export function PhoneSettingsHome({ usage, onOpenSection, onOpenSaved }: HomeProps) {
  const { t } = useTranslation(['settings', 'common'])
  const native = useNativeLang()
  const { uiLanguage, theme } = useSettings()
  const { activeColor } = useThemeColorDisplay()
  const colorLabel = useThemeColorLabel(activeColor)
  const here = useAccount((s) => s.here)
  const sync = useSync()
  const alert = useSettingsAlert(true)
  const [stored] = useStored()
  const orStatus = useStore(openrouter.connection, keyStatus)
  const dgStatus = useStore(deepgram.connection, keyStatus)

  const currentUiLabel = uiLanguage ? (uiLanguages.find((l) => l.code === uiLanguage)?.name ?? uiLanguage) : t('phone.systemLanguage')
  const currentExplainLabel = nativeLanguages.find((l) => l.code === native)?.label ?? native

  // AI 服务：真实密钥状态，出错和未连接明确区分
  const keyStatuses = [orStatus, dgStatus] as const
  const hasKeyError = keyStatuses.some((s) => s === 'replace' || s === 'storage')
  const linkedCount = keyStatuses.filter((s) => s === 'ready').length
  const pendingKey = keyStatuses.some((s) => s === 'pending')
  const checkingKey = keyStatuses.some((s) => s === 'checking')
  const keysStatus = hasKeyError
    ? { text: t('phone.keys.checkKeys'), bad: true }
    : linkedCount === 2
      ? { text: t('phone.keys.connected'), bad: false }
      : linkedCount === 1
        ? { text: t('phone.keys.oneLinked'), bad: false }
        : pendingKey
          ? { text: t('keys.state.pending'), bad: false }
          : checkingKey
            ? { text: t('keys.state.checking'), bad: false }
            : { text: t('keys.state.none'), bad: false }

  // 用量与费用：读取失败、暂无用量、实际金额明确区分
  const usageStatus = usage.failed ? { text: t('phone.home.loadFailed'), bad: true } : usage.spent !== null ? { text: t('phone.home.monthCost', { cost: usage.spent }), bad: false } : usage.rows ? { text: t('phone.home.noUsage'), bad: false } : { text: '', bad: false }

  // 账号与同步：未登录、红字告警、同步中、离线、待同步、已同步
  const accountStatus = !here
    ? { text: t('phone.home.signedOut'), bad: false }
    : alert
      ? { text: alert, bad: true }
      : sync.working
        ? { text: t('phone.home.syncing'), bad: false }
        : sync.trouble === 'offline'
          ? { text: t('phone.home.offline'), bad: false }
          : sync.waiting > 0
            ? { text: t('phone.home.pending'), bad: false }
            : { text: t('phone.home.synced'), bad: false }

  // 已存内容：读取失败、空、真实大小
  const savedBytes = Array.isArray(stored) ? stored.reduce((sum, item) => sum + item.bytes, 0) : 0
  const savedStatus =
    stored === 'failed' ? { text: t('phone.home.loadFailed'), bad: true } : stored === null ? { text: '', bad: false } : stored.length === 0 ? { text: t('phone.home.savedEmpty'), bad: false } : { text: savedBytes > 0 ? t('usage.stored.size', { size: savedBytes }) : t('phone.home.savedItems'), bad: false }

  // 诊断日志
  const logsStatus = useLogStatus(t('phone.home.noErrors'))

  const [sheet, setSheet] = useState<{ choice: HomeChoice; trigger: HTMLButtonElement } | null>(null)
  const open = (choice: HomeChoice) => (event: MouseEvent<HTMLButtonElement>) => setSheet({ choice, trigger: event.currentTarget })
  const close = () => {
    setSheet(null)
    sheet?.trigger.focus({ preventScroll: true })
  }
  useBackLayer(!!sheet, close)
  const titles = { explain: t('phone.explainLabel'), ui: t('language'), colors: t('themeColor.label'), mode: t('phone.themeLabel') }
  const choice = (key: HomeChoice) => ({ label: titles[key], expanded: sheet?.choice === key, onClick: open(key) })

  return (
    <>
      <HomeGroup>
        <GroupLabel>{t('phone.groups.language')}</GroupLabel>
        <Row icon="language" testId={ids.settings.nativeLanguage} {...choice('explain')} value={currentExplainLabel} />
        <Row icon="globe" testId={ids.settings.language} {...choice('ui')} value={currentUiLabel} />
      </HomeGroup>
      <HomeGroup>
        <GroupLabel>{t('phone.groups.ai')}</GroupLabel>
        <Row icon="key" id="keys" label={t('phone.keys.serviceKeys')} value={keysStatus.text} bad={keysStatus.bad} connected={!hasKeyError && linkedCount > 0} onClick={() => onOpenSection('keys')} />
        <Row icon="models" id="models" label={t('phone.home.modelsTitle')} onClick={() => onOpenSection('models')} />
        <Row icon="usage" id="usage" label={t('phone.home.usageTitle')} value={usageStatus.text} bad={usageStatus.bad} onClick={() => onOpenSection('usage')} />
      </HomeGroup>
      <HomeGroup>
        <GroupLabel>{t('phone.groups.accountData')}</GroupLabel>
        <Row icon="person" id="account" label={t('phone.home.accountTitle')} value={accountStatus.text} bad={accountStatus.bad} connected={!!here && !alert && !sync.working && !sync.trouble && !sync.waiting} onClick={() => onOpenSection('account')} />
        <Row icon="store" id="stored" label={t('phone.home.savedTitle')} value={savedStatus.text} bad={savedStatus.bad} onClick={onOpenSaved} />
        <Row icon="logs" id="diagnostics" label={t('common:diagnostics.title')} value={logsStatus.text} bad={logsStatus.bad} onClick={() => onOpenSection('diagnostics')} />
      </HomeGroup>
      <HomeGroup>
        <GroupLabel>{t('phone.groups.appearance')}</GroupLabel>
        <Row
          icon="palette"
          testId={ids.settings.colors}
          {...choice('colors')}
          value={
            <>
              <Swatches aria-hidden="true" />
              <span data-testid={ids.settings.themeColorValue}>{colorLabel}</span>
            </>
          }
        />
        <Row icon="contrast" testId={ids.settings.displayMode} {...choice('mode')} value={theme === 'system' ? t('followSystem') : t(theme)} />
      </HomeGroup>
      {sheet && <HomeSheet choice={sheet.choice} title={titles[sheet.choice]} onClose={close} />}
    </>
  )
}
