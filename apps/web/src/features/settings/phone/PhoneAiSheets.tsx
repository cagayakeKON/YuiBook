import { styled } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useSettings } from '../../../data/index.ts'
import { deepgram } from '../../../engine/deepgram/index.ts'
import { chooseModel, chosenModel, costOf, defaultModel, MODELS, modelName } from '../../../engine/models.ts'
import { type KeyProblem, keyStatus, openrouter } from '../../../engine/openrouter/index.ts'
import { attempt, background } from '../../../errors.ts'
import { ids } from '../../../testids.ts'
import { corner, role, typeSize } from '../../../theme/index.ts'
import { Bar, Button, Field, LinkButton, Pressable, toast } from '../../../ui/index.ts'
import { NAMES } from '../store.ts'
import { PhoneIcon } from './icons.tsx'
import { PhoneSheet } from './PhoneSheet.tsx'
import { GroupBody, PhoneNote } from './styles.ts'

/* ---------- Compact choice sheet for short Deepgram hear list ---------- */
const ChoiceRow = styled(Pressable)({
  '&&': {
    display: 'flex',
    alignItems: 'center',
    position: 'relative',
    width: '100%',
    gap: 12,
    minHeight: 56,
    padding: '12px 16px',
    borderRadius: 0,
    textAlign: 'left',
  },
  '& + &::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    background: `color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`,
  },
  '&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -2,
  },
  '& > .choice-text': {
    flex: 1,
    minWidth: 0,
    '& > b': {
      display: 'block',
      fontSize: typeSize.bodySmall,
      lineHeight: '22px',
      fontWeight: 550,
      color: role('on-surface'),
      overflowWrap: 'anywhere',
    },
    '& > small': {
      display: 'block',
      fontSize: typeSize.captionSmall,
      lineHeight: '19px',
      color: role('on-surface-variant'),
      marginTop: 2,
      textWrap: 'pretty',
    },
  },
  '& > .choice-mark': {
    color: role('primary'),
    flex: 'none',
    display: 'grid',
    placeItems: 'center',
  },
})

export function PhoneHearSheet({ onClose }: { onClose(): void }) {
  const { t } = useTranslation('settings')
  const { models } = useSettings()
  const current = chosenModel('hear', models)
  const def = defaultModel('hear').id

  return (
    <PhoneSheet title={t('phone.ai.hearModel')} onClose={onClose}>
      <GroupBody role="radiogroup" aria-label={t('phone.ai.hearModel')}>
        {MODELS.hear.suggested.map((m) => {
          const selected = current.id === m.id
          const cost = costOf('hear', m.id, null)
          const details = [m.id === def && t('models.default'), m.note && t(`models.note.${m.note}`), cost && (cost.dollars === 0 ? t('models.free') : t(`models.cost.${cost.per}`, { dollars: cost.dollars }))].filter(Boolean)
          return (
            <ChoiceRow
              key={m.id}
              role="radio"
              aria-checked={selected}
              data-testid={ids.settings.modelOption}
              data-id={m.id}
              onClick={() => {
                chooseModel('hear', m)
                onClose()
              }}
            >
              <span className="choice-text">
                <b>{modelName(m, t('models.system'))}</b>
                {details.length > 0 && <small>{details.join(' · ')}</small>}
              </span>
              {selected && (
                <span className="choice-mark">
                  <PhoneIcon name="ok" size={18} />
                </span>
              )}
            </ChoiceRow>
          )
        })}
      </GroupBody>
      <PhoneNote>{t('models.hear.about')}</PhoneNote>
    </PhoneSheet>
  )
}

/* ---------- Single-provider real key sheet ---------- */
const SERVICES = {
  openrouter: { keys: 'https://openrouter.ai/settings/keys', it: openrouter },
  deepgram: { keys: 'https://console.deepgram.com/', it: deepgram },
} as const

export type ProviderId = keyof typeof SERVICES

const KeyCard = styled('div')({
  padding: '15px 16px',
  display: 'grid',
  gap: 10,
  '& .status-line': {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: typeSize.bodySmall,
    lineHeight: '22px',
    fontWeight: 550,
    fontVariantNumeric: 'tabular-nums',
  },
  '& .dot': {
    flex: 'none',
    width: 8,
    height: 8,
    borderRadius: corner.joint,
    background: role('outline'),
    '&[data-state=ready]': { background: role('chart-3') },
    '&:is([data-state=replace],[data-state=storage])': { background: role('error') },
  },
  '& small': {
    display: 'block',
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    color: role('on-surface-variant'),
    textWrap: 'pretty',
    fontVariantNumeric: 'tabular-nums',
  },
  '& .wrong': { color: role('error') },
  '& .used': { display: 'grid', gap: 6 },
})

const FormArea = styled('div')({
  display: 'grid',
  gap: 10,
  marginTop: 4,
})

const ButtonRow = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  alignItems: 'center',
  marginTop: 4,
})

export function PhoneKeySheet({ id, onClose }: { id: ProviderId; onClose(): void }) {
  const { t } = useTranslation(['settings', 'common'])
  const { keys, it } = SERVICES[id]
  const service = NAMES[id]
  const connection = useStore(it.connection)
  const { state, tail, usage, problem } = connection
  const status = keyStatus(connection)
  const on = state === 'on'
  const limit = usage?.limit ?? null

  const request = useRef<AbortController | null>(null)
  const [editing, setEditing] = useState(!on)
  const [typed, setTyped] = useState('')
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [wrong, setWrong] = useState<KeyProblem | null>(null)

  useEffect(() => {
    const stop = () => request.current?.abort()
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])

  // 当连接变为未连接时自动切到输入框，已连接时收起输入框
  useEffect(() => {
    if (!on) setEditing(true)
  }, [on])

  const resetForm = () => {
    request.current?.abort()
    request.current = null
    setAsking(false)
    setTyped('')
    setWrong(null)
  }

  const connect = async () => {
    if (!typed.trim() || asking || saving) return
    setAsking(true)
    setWrong(null)
    const current = new AbortController()
    request.current = current
    const found = await it.connect(typed, { signal: current.signal, saving: () => setSaving(true) })
    if (current.signal.aborted || current !== request.current) return
    request.current = null
    setSaving(false)
    setAsking(false)
    if (found) setWrong(found)
    else {
      resetForm()
      setEditing(false)
      onClose()
    }
  }

  const disconnect = async () => {
    const result = await attempt(() => it.disconnect(), {
      area: 'settings',
      level: 'critical',
      code: 'keys.remove',
      operation: id === 'openrouter' ? 1 : 2,
      retry: async () => {
        await it.disconnect()
      },
    })
    if (result.ok) {
      toast(t('keys.disconnected', { service }), {
        label: t('common:action.undo'),
        run: () => void background(result.value, { area: 'settings', level: 'error', code: 'keys.failed' }),
      })
      onClose()
    }
  }

  return (
    <PhoneSheet title={service} onClose={onClose}>
      <GroupBody data-testid={ids.settings.key} data-id={id} data-state={state}>
        <KeyCard>
          <div className="status-line">
            <i className="dot" data-state={status} />
            <span>
              {t(`keys.state.${status}`)}
              {on && ` · ${t('keys.tail', { tail })}`}
            </span>
          </div>
          <small>{t(`keys.${id}.use`)}</small>

          {problem && !editing && (
            <div className="used">
              <small className={problem === 'unknown' ? 'wrong' : ''}>{t(`keys.later.${problem}`, { service })}</small>
              {problem !== 'unknown' && (
                <ButtonRow>
                  <Button testId={ids.settings.retryKey} data-id={id} variant="tonal" onClick={() => void it.refresh()}>
                    {t('common:action.retry')}
                  </Button>
                </ButtonRow>
              )}
            </div>
          )}

          {status === 'ready' && usage && (
            <div className="used">
              {limit !== null && <Bar percent={limit > 0 ? (usage.used / limit) * 100 : 100} />}
              <small>{limit === null ? t('keys.noLimit', { used: usage.used, service }) : t('keys.used', { used: usage.used, limit })}</small>
            </div>
          )}

          {saving ? (
            <small role="status">{t('keys.saving')}</small>
          ) : on && !editing ? (
            <ButtonRow>
              <Button testId={ids.settings.keyEnter} data-id={id} variant="tonal" onClick={() => setEditing(true)}>
                {t('keys.replace')}
              </Button>
              <Button testId={ids.settings.keyDisconnect} data-id={id} color="error" onClick={() => void disconnect()}>
                {t('keys.disconnect')}
              </Button>
            </ButtonRow>
          ) : (
            <FormArea>
              <Field
                testId={ids.settings.keyInput}
                label={t('keys.field', { service })}
                hideLabel
                type="password"
                value={typed}
                disabled={saving || state === 'loading'}
                onChange={(text) => {
                  request.current?.abort()
                  request.current = null
                  setAsking(false)
                  setWrong(null)
                  setTyped(text)
                }}
                placeholder={t(`keys.${id}.placeholder`)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  void connect()
                }}
              />
              <small className={wrong ? 'wrong' : ''} role={wrong ? 'alert' : undefined} data-testid={ids.settings.keyStatus} data-state={wrong ?? 'idle'}>
                {wrong ? t(`keys.problem.${wrong}`, { service }) : t(`keys.${id}.hint`)}
              </small>
              <ButtonRow>
                <Button testId={ids.settings.keyConnect} variant="filled" disabled={!typed.trim() || asking || saving || state === 'loading'} onClick={() => void connect()}>
                  {saving ? t('keys.saving') : asking ? t('keys.asking') : t('keys.connect')}
                </Button>
                {on && (
                  <Button
                    testId={ids.settings.keyEnter}
                    data-id={id}
                    onClick={() => {
                      resetForm()
                      setEditing(false)
                    }}
                  >
                    {t('common:action.cancel')}
                  </Button>
                )}
              </ButtonRow>
              <div>
                <LinkButton testId={ids.settings.keyCreate} href={keys}>
                  {t('keys.create', { service })}
                </LinkButton>
              </div>
            </FormArea>
          )}
        </KeyCard>
      </GroupBody>
      <PhoneNote>{t('keys.note')}</PhoneNote>
    </PhoneSheet>
  )
}
