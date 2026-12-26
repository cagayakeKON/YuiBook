import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type ModelChoice, type ModelUse, useCurrentBook, useSettings } from '../../../data/index.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { chooseModel, chosenModel, defaultModel, modelName, SYSTEM_VOICE } from '../../../engine/models.ts'
import { catalog, keyStatus, loadCatalog, openrouter } from '../../../engine/openrouter/index.ts'
import { ids } from '../../../testids.ts'
import { openVoices, useVoiceLabel } from '../../player/index.ts'
import { LISTED } from '../ModelSettings.tsx'
import { QuoteSwitch } from '../QuoteSwitch.tsx'
import { NAMES } from '../store.ts'
import type { useUsage } from '../useUsage.ts'
import { PhoneIcon } from './icons.tsx'
import type { ProviderId } from './PhoneAiSheets.tsx'
import { AiCard, AiDeviceHint, AiHeaderRow, AiInnerBox, AiInnerName, AiInnerRow, AiInnerTail, AiVoiceSwitch, GroupBody, GroupSection, PhoneNote, RowButton, RowName, RowTail, SegButton, SegGroup, SubGroupLabel } from './styles.ts'

export type AiGroup = 'text' | 'speech' | 'align'

function useModelTrouble(use: ModelUse, id: string): string | null {
  const { t } = useTranslation('settings')
  const { state, all, models } = useStore(catalog[use === 'hear' ? 'text' : use])
  if (use === 'hear' || state !== 'ready' || id === SYSTEM_VOICE) return null
  if (!all.has(id)) return t('models.gone')
  const ends = models.find((m) => m.id === id)?.ends
  return ends ? t('models.ends', { date: new Date(`${ends}T00:00`) }) : null
}

interface AiSettingsProps {
  usage: ReturnType<typeof useUsage>
  expanded: AiGroup | null
  onExpanded(next: AiGroup | null): void
  onPickModel(use: ModelUse, returnKey: string): void
  onOpenProvider(service: ProviderId, returnKey: string): void
  onOpenKeys(returnKey: string): void
  onOpenUsage(returnKey: string): void
}

export function PhoneAiSettings({ usage, expanded, onExpanded, onPickModel, onOpenProvider, onOpenKeys, onOpenUsage }: AiSettingsProps) {
  const { t } = useTranslation('settings')
  const { models, voice } = useSettings()
  const hasBook = !!useCurrentBook()
  const voiceLabel = useVoiceLabel()

  const orStatus = useStore(openrouter.connection, keyStatus)
  const dgStatus = useStore(deepgram.connection, keyStatus)
  const orReady = orStatus === 'ready'

  // 已连接 OpenRouter 时顺便校验所选模型是否下线；未连接时不主动拉取列表
  useEffect(() => {
    if (orReady) for (const use of LISTED) void loadCatalog(use)
  }, [orReady])

  const textModel = chosenModel('text', models)
  const speechModel = chosenModel('speech', models)
  const hearModel = chosenModel('hear', models)
  const decideModel = chosenModel('decide', models)

  const lastAiSpeech = useRef<ModelChoice | null>(speechModel.id !== SYSTEM_VOICE ? speechModel : null)
  if (speechModel.id !== SYSTEM_VOICE) lastAiSpeech.current = speechModel

  const textTrouble = useModelTrouble('text', textModel.id)
  const speechTrouble = useModelTrouble('speech', speechModel.id)
  const decideTrouble = useModelTrouble('decide', decideModel.id)

  const systemLabel = t('models.system')
  const textName = modelName(textModel, systemLabel)
  const isDeviceVoice = speechModel.id === SYSTEM_VOICE
  const speechName = modelName(speechModel, systemLabel)
  const hearName = modelName(hearModel, systemLabel)
  const decideName = modelName(decideModel, systemLabel)

  const statusText = (status: ReturnType<typeof keyStatus>) => {
    if (status === 'ready') return { text: t('phone.keys.connected'), bad: false, muted: false }
    if (status === 'none') return { text: t('phone.keys.notConnected'), bad: false, muted: false }
    if (status === 'replace' || status === 'storage') return { text: t(`keys.state.${status}`), bad: true, muted: false }
    return { text: t(`keys.state.${status}`), bad: false, muted: true }
  }

  const orDisplay = statusText(orStatus)
  const dgDisplay = statusText(dgStatus)

  const connectedCount = [orStatus, dgStatus].filter((s) => s === 'ready').length
  const hasKeyError = [orStatus, dgStatus].some((s) => s === 'replace' || s === 'storage')
  const keysTail = hasKeyError ? { text: t('phone.keys.checkKeys'), bad: true } : { text: t('phone.keys.count', { connected: connectedCount, total: 2 }), bad: false }

  const usageTail = usage.failed ? { text: t('phone.home.loadFailed'), bad: true } : usage.spent !== null ? { text: t('usage.dollars', { cost: usage.spent }), bad: false } : { text: '', bad: false }

  const toggle = (group: AiGroup) => onExpanded(expanded === group ? null : group)

  const setVoiceMode = (mode: 'ai' | 'system') => {
    if (mode === 'system') {
      if (!isDeviceVoice) chooseModel('speech', { id: SYSTEM_VOICE, name: '' })
      return
    }
    if (isDeviceVoice) chooseModel('speech', lastAiSpeech.current ?? defaultModel('speech'))
  }

  const providerRow = (service: ProviderId, scope: AiGroup) => {
    const info = service === 'openrouter' ? orDisplay : dgDisplay
    const returnKey = `provider:${scope}:${service}`
    return (
      <AiInnerRow data-testid={ids.settings.aiProvider} data-id={service} data-return={returnKey} onClick={() => onOpenProvider(service, returnKey)}>
        <AiInnerName>{NAMES[service]}</AiInnerName>
        <AiInnerTail data-bad={info.bad ? '' : undefined} data-muted={info.muted ? '' : undefined}>
          <span>{info.text}</span>
          <PhoneIcon name="right" size={16} />
        </AiInnerTail>
      </AiInnerRow>
    )
  }

  return (
    <>
      <AiCard>
        <AiHeaderRow data-testid={ids.settings.aiGroup} data-id="text" aria-expanded={expanded === 'text'} onClick={() => toggle('text')}>
          <span className="row-icon">
            <PhoneIcon name="ask" />
          </span>
          <RowName className="row-title">
            {t('phone.ai.textTitle')}
            {expanded !== 'text' && (
              <>
                <small>{textName}</small>
                {textTrouble && <small data-bad="">{textTrouble}</small>}
              </>
            )}
          </RowName>
          <RowTail className="row-chevron">
            <PhoneIcon name={expanded === 'text' ? 'up' : 'down'} size={16} />
          </RowTail>
        </AiHeaderRow>
        {expanded === 'text' && (
          <AiInnerBox>
            <AiInnerRow data-testid={ids.settings.model} data-id="text" data-model={textModel.id} data-return="model:text" onClick={() => onPickModel('text', 'model:text')}>
              <AiInnerName>
                {t('phone.ai.textModel')}
                {textModel.id === defaultModel('text').id && !textTrouble && <small>{t('models.default')}</small>}
                {textTrouble && <small data-bad="">{textTrouble}</small>}
              </AiInnerName>
              <AiInnerTail>
                <span>{textName}</span>
                <PhoneIcon name="right" size={16} />
              </AiInnerTail>
            </AiInnerRow>
            {providerRow('openrouter', 'text')}
          </AiInnerBox>
        )}
      </AiCard>

      <AiCard>
        <AiHeaderRow data-testid={ids.settings.aiGroup} data-id="speech" aria-expanded={expanded === 'speech'} onClick={() => toggle('speech')}>
          <span className="row-icon">
            <PhoneIcon name="voice" />
          </span>
          <RowName className="row-title">
            {t('phone.ai.speechTitle')}
            {expanded !== 'speech' && (
              <>
                <small>{isDeviceVoice ? t('phone.ai.deviceVoiceSummary') : speechName}</small>
                {speechTrouble && <small data-bad="">{speechTrouble}</small>}
              </>
            )}
          </RowName>
          <RowTail className="row-chevron">
            <PhoneIcon name={expanded === 'speech' ? 'up' : 'down'} size={16} />
          </RowTail>
        </AiHeaderRow>
        {expanded === 'speech' && (
          <AiInnerBox>
            <AiVoiceSwitch>
              <SegGroup data-full="" role="group" aria-label={t('phone.ai.voiceMode')}>
                <SegButton data-testid={ids.settings.aiVoiceMode} data-id="ai" aria-pressed={!isDeviceVoice} onClick={() => setVoiceMode('ai')}>
                  {t('phone.ai.aiVoice')}
                </SegButton>
                <SegButton data-testid={ids.settings.aiVoiceMode} data-id="system" aria-pressed={isDeviceVoice} onClick={() => setVoiceMode('system')}>
                  {t('phone.ai.deviceVoice')}
                </SegButton>
              </SegGroup>
            </AiVoiceSwitch>
            {isDeviceVoice ? (
              <AiDeviceHint>{t('phone.ai.deviceVoiceHint')}</AiDeviceHint>
            ) : (
              <>
                <AiInnerRow data-testid={ids.settings.model} data-id="speech" data-model={speechModel.id} data-return="model:speech" onClick={() => onPickModel('speech', 'model:speech')}>
                  <AiInnerName>
                    {t('phone.ai.speechModel')}
                    {speechModel.id === defaultModel('speech').id && !speechTrouble && <small>{t('models.default')}</small>}
                    {speechTrouble && <small data-bad="">{speechTrouble}</small>}
                  </AiInnerName>
                  <AiInnerTail>
                    <span>{speechName}</span>
                    <PhoneIcon name="right" size={16} />
                  </AiInnerTail>
                </AiInnerRow>
                {hasBook && (
                  <AiInnerRow data-testid={ids.settings.voice} data-return="voice" onClick={() => openVoices()}>
                    <AiInnerName>{t('phone.ai.voiceLabel')}</AiInnerName>
                    <AiInnerTail>
                      <span>{voiceLabel(voice)}</span>
                      <PhoneIcon name="right" size={16} />
                    </AiInnerTail>
                  </AiInnerRow>
                )}
                {providerRow('openrouter', 'speech')}
              </>
            )}
          </AiInnerBox>
        )}
      </AiCard>

      <AiCard>
        <AiHeaderRow data-testid={ids.settings.aiGroup} data-id="align" aria-expanded={expanded === 'align'} onClick={() => toggle('align')}>
          <span className="row-icon">
            <PhoneIcon name="align" />
          </span>
          <RowName className="row-title">
            {t('phone.ai.alignTitle')}
            {expanded !== 'align' && (
              <>
                <small>{`${hearName} · ${decideName}`}</small>
                {decideTrouble && <small data-bad="">{decideTrouble}</small>}
              </>
            )}
          </RowName>
          <RowTail className="row-chevron">
            <PhoneIcon name={expanded === 'align' ? 'up' : 'down'} size={16} />
          </RowTail>
        </AiHeaderRow>
        {expanded === 'align' && (
          <AiInnerBox>
            <AiInnerRow data-testid={ids.settings.model} data-id="hear" data-model={hearModel.id} data-return="model:hear" onClick={() => onPickModel('hear', 'model:hear')}>
              <AiInnerName>
                {t('phone.ai.hearModel')}
                {hearModel.id === defaultModel('hear').id && <small>{t('models.default')}</small>}
              </AiInnerName>
              <AiInnerTail>
                <span>{hearName}</span>
                <PhoneIcon name="right" size={16} />
              </AiInnerTail>
            </AiInnerRow>
            {providerRow('deepgram', 'align')}
            <AiInnerRow data-testid={ids.settings.model} data-id="decide" data-model={decideModel.id} data-return="model:decide" onClick={() => onPickModel('decide', 'model:decide')}>
              <AiInnerName>
                {t('phone.ai.decideModel')}
                {decideTrouble ? <small data-bad="">{decideTrouble}</small> : <small>{decideModel.id === defaultModel('decide').id ? `${t('models.default')} · ${t('phone.ai.decideHint')}` : t('phone.ai.decideHint')}</small>}
              </AiInnerName>
              <AiInnerTail>
                <span>{decideName}</span>
                <PhoneIcon name="right" size={16} />
              </AiInnerTail>
            </AiInnerRow>
            {providerRow('openrouter', 'align')}
          </AiInnerBox>
        )}
      </AiCard>

      <GroupSection>
        <SubGroupLabel>{t('phone.groups.manageServices')}</SubGroupLabel>
        <GroupBody>
          <QuoteSwitch />
          <RowButton data-row="" data-testid={ids.settings.modelKeys} data-return="keys" onClick={() => onOpenKeys('keys')}>
            <span className="row-icon">
              <PhoneIcon name="key" />
            </span>
            <RowName>{t('phone.keys.serviceKeys')}</RowName>
            <RowTail data-bad={keysTail.bad ? '' : undefined}>
              <span>{keysTail.text}</span>
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>
          <RowButton data-row="" data-testid={ids.settings.aiUsage} data-return="usage" onClick={() => onOpenUsage('usage')}>
            <span className="row-icon">
              <PhoneIcon name="usage" />
            </span>
            <RowName>{t('phone.home.usageTitle')}</RowName>
            <RowTail data-bad={usageTail.bad ? '' : undefined}>
              {usageTail.text && <span>{usageTail.text}</span>}
              <PhoneIcon name="right" size={16} />
            </RowTail>
          </RowButton>
        </GroupBody>
      </GroupSection>

      <PhoneNote>{t('phone.keys.sharedNote')}</PhoneNote>
    </>
  )
}
