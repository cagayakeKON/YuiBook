import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { report } from '../../diagnostics.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { type KeyProblem, openrouter } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Bar, Button, Field, FootNote, LinkButton, toast } from '../../ui/index.ts'
import { Card, Lead } from './parts.tsx'
import { NAMES } from './store.ts'

const Row = styled('div')({
  padding: '14px 12px 14px 18px',
  background: role('paper'),
  '& > .head': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 12, alignItems: 'center', '& b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 } },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', fontVariantNumeric: 'tabular-nums' },
  '& > .used': { display: 'grid', gap: 6, padding: '10px 6px 0 0' },
  '& .wrong': { color: role('error') },
})
const Entry = styled('div')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  gap: '8px 10px',
  alignItems: 'start',
  padding: '12px 6px 0 0',
  '& > button': { height: 48 },
  '& > .wide': { gridColumn: '1/-1' },
  [theme.breakpoints.down(420)]: { gridTemplateColumns: 'minmax(0,1fr)' },
}))

const SERVICES = {
  openrouter: { keys: 'https://openrouter.ai/settings/keys', it: openrouter },
  deepgram: { keys: 'https://console.deepgram.com/', it: deepgram },
} as const
type Id = keyof typeof SERVICES

/** 一个服务：填密钥、连上以后看用了多少、断开 */
function KeyRow({ id }: { id: Id }) {
  const { t } = useTranslation(['settings', 'common'])
  const { keys, it } = SERVICES[id]
  const service = NAMES[id]
  const { state, tail, usage, problem } = useStore(it.connection)
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [asking, setAsking] = useState(false)
  const [wrong, setWrong] = useState<KeyProblem | null>(null)

  const forget = () => {
    setOpen(false)
    setTyped('')
    setWrong(null)
  }
  const connect = async () => {
    if (!typed.trim() || asking) return
    setAsking(true)
    setWrong(null)
    const found = await it.connect(typed)
    setAsking(false)
    if (found) setWrong(found)
    else forget()
  }
  const disconnect = async () => {
    try {
      const undo = await it.disconnect()
      toast(t('keys.disconnected', { service }), { label: t('common:action.undo'), run: () => void undo().catch(() => report({ area: 'settings', level: 'error', code: 'keys.failed' })) })
    } catch {
      report({
        area: 'settings',
        level: 'critical',
        code: 'keys.remove',
        operation: id === 'openrouter' ? 1 : 2,
        retry: async () => {
          await it.disconnect()
        },
      })
    }
  }
  const on = state === 'on'
  const limit = usage?.limit ?? null
  return (
    <Row data-testid={ids.settings.key} data-id={id} data-state={state}>
      <div className="head">
        <div>
          <b>{service}</b>
          <small>{on ? t('keys.connected', { tail }) : t(`keys.${id}.use`)}</small>
        </div>
        {on ? (
          <Button testId={ids.settings.keyDisconnect} data-id={id} onClick={() => void disconnect()}>
            {t('keys.disconnect')}
          </Button>
        ) : (
          <Button testId={ids.settings.keyEnter} data-id={id} variant={open ? 'text' : 'tonal'} disabled={state === 'loading'} onClick={() => (open ? forget() : setOpen(true))}>
            {open ? t('common:action.cancel') : t('keys.enter')}
          </Button>
        )}
      </div>
      {problem && (
        <div className="used">
          <small className={problem === 'unknown' ? 'wrong' : ''}>{t(`keys.later.${problem}`, { service })}</small>
        </div>
      )}
      {on && !problem && usage && (
        <div className="used">
          {limit !== null && <Bar percent={limit > 0 ? (usage.used / limit) * 100 : 100} />}
          <small>{limit === null ? t('keys.noLimit', { used: usage.used, service }) : t('keys.used', { used: usage.used, limit })}</small>
        </div>
      )}
      {!on && open && (
        <Entry>
          <Field
            testId={ids.settings.keyInput}
            label={t('keys.field', { service })}
            hideLabel
            autoFocus
            type="password"
            value={typed}
            onChange={setTyped}
            placeholder={t(`keys.${id}.placeholder`)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              void connect()
            }}
          />
          <Button testId={ids.settings.keyConnect} variant="filled" disabled={!typed.trim() || asking} onClick={() => void connect()}>
            {asking ? t('keys.asking') : t('keys.connect')}
          </Button>
          <small className={`wide${wrong ? ' wrong' : ''}`} role={wrong ? 'alert' : undefined} data-testid={ids.settings.keyStatus} data-state={wrong ?? 'idle'}>
            {wrong ? t(`keys.problem.${wrong}`, { service }) : t(`keys.${id}.hint`)}
          </small>
          <span className="wide">
            <LinkButton testId={ids.settings.keyCreate} href={keys}>
              {t('keys.create', { service })}
            </LinkButton>
          </span>
        </Entry>
      )}
    </Row>
  )
}

/** 用户自己的两把密钥。只存在这台设备上，画面上只看得到最后四个字 */
export function KeySettings() {
  const { t } = useTranslation('settings')
  return (
    <>
      <Lead>{t('keys.lead')}</Lead>
      <Card>
        <KeyRow id="openrouter" />
        <KeyRow id="deepgram" />
      </Card>
      <FootNote sx={{ mt: 4 }}>{t('keys.note')}</FootNote>
    </>
  )
}
