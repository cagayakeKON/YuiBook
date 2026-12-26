import { isNativeLang, nativeLanguages } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useAccount } from '../../../data/account.ts'
import { setSettings, useNativeLang, useSettings } from '../../../data/index.ts'
import { useSync } from '../../../data/sync/index.ts'
import { diagnostics } from '../../../diagnostics.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { keyStatus, openrouter } from '../../../engine/openrouter/index.ts'
import { ids, partOf } from '../../../testids.ts'
import { usePwa } from '../../pwa/index.ts'
import { useStored } from '../StoredContent.tsx'
import type { Section } from '../store.ts'
import { ThemeColorPicker, useThemeColorDisplay, useThemeColorLabel } from '../ThemeColorPicker.tsx'
import { useSettingsAlert } from '../useAttention.ts'
import type { useUsage } from '../useUsage.ts'
import { PhoneIcon } from './icons.tsx'
import { ReadingScene } from './ReadingScene.tsx'
import { GroupBody, GroupLabel, GroupSection, InlineNote, InlinePickerBox, RowButton, RowName, RowStatic, RowTail, SegButton, SegGroup } from './styles.ts'

export type InlinePicker = 'ui' | 'explain' | 'colors' | null

const SYSTEM = 'system'

interface HomeProps {
  usage: ReturnType<typeof useUsage>
  inlinePicker: InlinePicker
  onInlinePicker(next: InlinePicker): void
  onOpenSection(section: Section): void
  onOpenSaved(): void
  onOpenPwa(): void
}

export function PhoneSettingsHome({ usage, inlinePicker, onInlinePicker, onOpenSection, onOpenSaved, onOpenPwa }: HomeProps) {
  const { t } = useTranslation(['settings', 'account', 'common', 'pwa'])
  const native = useNativeLang()
  const { uiLanguage, theme } = useSettings()
  const { activeColor } = useThemeColorDisplay()
  const closeColors = useCallback(() => onInlinePicker(null), [onInlinePicker])
  const colorLabel = useThemeColorLabel(activeColor)
  const here = useAccount((s) => s.here)
  const sync = useSync()
  const alert = useSettingsAlert(true)
  const [stored] = useStored()
  const pwaState = usePwa()
  const orStatus = useStore(openrouter.connection, keyStatus)
  const dgStatus = useStore(deepgram.connection, keyStatus)

  const uiTrigger = useRef<HTMLButtonElement>(null)
  const explainTrigger = useRef<HTMLButtonElement>(null)

  const currentUiLabel = uiLanguage ? (uiLanguages.find((l) => l.code === uiLanguage)?.name ?? uiLanguage) : t('phone.systemLanguage')
  const currentExplainLabel = nativeLanguages.find((l) => l.code === native)?.label ?? native

  // AI 服务：真实密钥状态，出错和未连接明确区分
  const keyStatuses = [orStatus, dgStatus] as const
  const hasKeyError = keyStatuses.some((s) => s === 'replace' || s === 'storage')
  const linkedCount = keyStatuses.filter((s) => s === 'ready').length
  const pendingKey = keyStatuses.some((s) => s === 'pending')
  const checkingKey = keyStatuses.some((s) => s === 'checking')
  const modelsStatus = hasKeyError
    ? { text: t('phone.keys.checkKeys'), bad: true }
    : linkedCount === 2
      ? { text: t('phone.keys.connected'), bad: false }
      : linkedCount === 1
        ? { text: t('phone.keys.oneLinked'), bad: false }
        : pendingKey
          ? { text: t('keys.state.pending'), bad: false }
          : checkingKey
            ? { text: t('keys.state.checking'), bad: false }
            : { text: '', bad: false }

  // 用量与费用：读取失败、暂无用量、实际金额明确区分
  const usageStatus = usage.failed ? { text: t('phone.home.loadFailed'), bad: true } : usage.spent !== null ? { text: t('usage.dollars', { cost: usage.spent }), bad: false } : usage.rows ? { text: t('phone.home.noUsage'), bad: false } : { text: '', bad: false }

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
  const errors = diagnostics.summary().errors
  const logsStatus = errors > 0 ? { text: t('logs.errors', { count: errors }), bad: true } : { text: t('phone.home.noErrors'), bad: false }

  const pwaRowTitle = pwaState.standalone || pwaState.installed ? t('pwa:phoneRow.offlineTitle') : t('pwa:phoneRow.installTitle')
  const pwaRowStatus = pwaState.updateReady ? t('pwa:status.updateShort') : pwaState.offlineStatus === 'ready' ? t('pwa:status.readyShort') : pwaState.canPrompt ? t('pwa:action.install') : !pwaState.standalone && !pwaState.installed ? t('pwa:action.howToShort') : ''

  const togglePicker = (which: Exclude<InlinePicker, null>) => {
    onInlinePicker(inlinePicker === which ? null : which)
  }

  const pickUiLanguage = (value: string) => {
    setSettings({ uiLanguage: value === SYSTEM ? null : value })
    onInlinePicker(null)
    uiTrigger.current?.focus({ preventScroll: true })
  }

  const pickExplainLanguage = (code: string) => {
    if (isNativeLang(code)) setSettings({ nativeLang: code })
    onInlinePicker(null)
    explainTrigger.current?.focus({ preventScroll: true })
  }

  return (
    <>
      <GroupSection>
        <GroupBody>
          <ReadingScene native={native} />
          <RowStatic data-row="">
            <span className="row-icon">
              <PhoneIcon name="sun" />
            </span>
            <RowName>{t('phone.themeLabel')}</RowName>
            <SegGroup role="group" aria-label={t('phone.themeLabel')}>
              {(['system', 'light', 'dark'] as const).map((option) => (
                <SegButton key={option} data-testid={ids.settings.theme} data-id={option} aria-pressed={theme === option} onClick={() => setSettings({ theme: option })}>
                  {t(option)}
                </SegButton>
              ))}
            </SegGroup>
          </RowStatic>

          <RowButton data-row="" data-testid={ids.settings.colors} aria-expanded={inlinePicker === 'colors'} onClick={() => togglePicker('colors')}>
            <span className="row-icon">
              <PhoneIcon name="palette" />
            </span>
            <RowName>{t('themeColor.label')}</RowName>
            <RowTail>
              <span aria-hidden="true" style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', background: 'var(--primary)' }} />
              <span data-testid={ids.settings.themeColorValue}>{colorLabel}</span>
              <PhoneIcon name={inlinePicker === 'colors' ? 'up' : 'down'} size={16} />
            </RowTail>
          </RowButton>
          {inlinePicker === 'colors' && (
            <InlinePickerBox data-inline="">
              <ThemeColorPicker onDone={closeColors} />
            </InlinePickerBox>
          )}

          <RowButton ref={uiTrigger} data-row="" data-testid={ids.settings.language} aria-expanded={inlinePicker === 'ui'} onClick={() => togglePicker('ui')}>
            <span className="row-icon">
              <PhoneIcon name="language" />
            </span>
            <RowName className="row-title">{t('language')}</RowName>
            <RowTail>
              <span>{currentUiLabel}</span>
              <PhoneIcon name={inlinePicker === 'ui' ? 'up' : 'down'} size={16} />
            </RowTail>
          </RowButton>
          {inlinePicker === 'ui' && (
            <InlinePickerBox data-inline="">
              <SegGroup data-full="" role="group" aria-label={t('language')}>
                {[{ value: SYSTEM, label: t('phone.systemLanguage') }, ...uiLanguages.map((l) => ({ value: l.code, label: l.name }))].map((opt) => (
                  <SegButton key={opt.value} data-testid={partOf.option(ids.settings.language)} data-id={opt.value} aria-pressed={(uiLanguage ?? SYSTEM) === opt.value} onClick={() => pickUiLanguage(opt.value)}>
                    {opt.label}
                  </SegButton>
                ))}
              </SegGroup>
              <InlineNote>{t('phone.languageHint')}</InlineNote>
            </InlinePickerBox>
          )}

          <RowButton ref={explainTrigger} data-row="" data-testid={ids.settings.nativeLanguage} aria-expanded={inlinePicker === 'explain'} onClick={() => togglePicker('explain')}>
            <span className="row-icon">
              <PhoneIcon name="book" />
            </span>
            <RowName className="row-title">{t('phone.explainLabel')}</RowName>
            <RowTail>
              <span>{currentExplainLabel}</span>
              <PhoneIcon name={inlinePicker === 'explain' ? 'up' : 'down'} size={16} />
            </RowTail>
          </RowButton>
          {inlinePicker === 'explain' && (
            <InlinePickerBox data-inline="">
              <SegGroup data-full="" role="group" aria-label={t('phone.explainLabel')}>
                {nativeLanguages.map((l) => (
                  <SegButton key={l.code} data-testid={partOf.option(ids.settings.nativeLanguage)} data-id={l.code} aria-pressed={native === l.code} onClick={() => pickExplainLanguage(l.code)}>
                    {l.label}
                  </SegButton>
                ))}
              </SegGroup>
              <InlineNote>{t('phone.explainHint')}</InlineNote>
            </InlinePickerBox>
          )}
        </GroupBody>
      </GroupSection>

      {!pwaState.nativeShell && (
        <GroupSection>
          <GroupBody>
            <RowButton data-row="" data-testid={ids.pwa.settingsRow} data-id="pwa" onClick={onOpenPwa}>
              <span className="row-icon">
                <PhoneIcon name="install" />
              </span>
              <RowName>{pwaRowTitle}</RowName>
              <RowTail>
                {pwaRowStatus && <span>{pwaRowStatus}</span>}
                <PhoneIcon name="right" size={16} />
              </RowTail>
            </RowButton>
          </GroupBody>
        </GroupSection>
      )}

      <GroupSection>
        <GroupLabel>{t('phone.groups.ai')}</GroupLabel>
        <GroupBody>
          <RowButton data-row="" data-testid={ids.settings.section} data-id="models" onClick={() => onOpenSection('models')}>
            <span className="row-icon">
              <PhoneIcon name="models" />
            </span>
            <RowName>
              {t('phone.home.modelsTitle')}
              <small>{t('phone.home.modelsSummary')}</small>
            </RowName>
            <RowTail data-bad={modelsStatus.bad ? '' : undefined}>
              {modelsStatus.text && <span>{modelsStatus.text}</span>}
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>

          <RowButton data-row="" data-testid={ids.settings.section} data-id="usage" onClick={() => onOpenSection('usage')}>
            <span className="row-icon">
              <PhoneIcon name="usage" />
            </span>
            <RowName>{t('phone.home.usageTitle')}</RowName>
            <RowTail data-bad={usageStatus.bad ? '' : undefined}>
              {usageStatus.text && <span>{usageStatus.text}</span>}
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>
        </GroupBody>
      </GroupSection>

      <GroupSection>
        <GroupLabel>{t('phone.groups.accountData')}</GroupLabel>
        <GroupBody>
          <RowButton data-row="" data-testid={ids.settings.section} data-id="account" onClick={() => onOpenSection('account')}>
            <span className="row-icon">
              <PhoneIcon name="person" />
            </span>
            <RowName>{t('phone.home.accountTitle')}</RowName>
            <RowTail data-bad={accountStatus.bad ? '' : undefined}>
              <span>{accountStatus.text}</span>
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>

          <RowButton data-row="" data-testid={ids.settings.section} data-id="stored" onClick={onOpenSaved}>
            <span className="row-icon">
              <PhoneIcon name="store" />
            </span>
            <RowName>{t('phone.home.savedTitle')}</RowName>
            <RowTail data-bad={savedStatus.bad ? '' : undefined}>
              {savedStatus.text && <span>{savedStatus.text}</span>}
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>

          <RowButton data-row="" data-testid={ids.settings.section} data-id="diagnostics" onClick={() => onOpenSection('diagnostics')}>
            <span className="row-icon">
              <PhoneIcon name="logs" />
            </span>
            <RowName>{t('common:diagnostics.title')}</RowName>
            <RowTail data-bad={logsStatus.bad ? '' : undefined}>
              <span>{logsStatus.text}</span>
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>
        </GroupBody>
      </GroupSection>
    </>
  )
}
