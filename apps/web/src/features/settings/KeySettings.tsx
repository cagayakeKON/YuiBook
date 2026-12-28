import { styled } from '@mui/material/styles'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { deepgram } from '../../engine/deepgram/index.ts'
import { type KeyProblem, keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { attempt, background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Bar, Button, Field, FootNote, Icon, LinkButton, toast } from '../../ui/index.ts'
import { Card, Lead, onPhone, rule } from './parts.tsx'
import { NAMES, useSettingsView } from './store.ts'
import { WindowsInsecure } from './WindowsSettings.tsx'

const Row = styled('div')({
  [onPhone]: {
    paddingBlock: 20,
    '& > .head b': { fontSize: typeSize.subtitle, fontWeight: 600, marginBottom: 3 },
    '& > .head button': { minHeight: 44, maxWidth: '44vw', whiteSpace: 'normal' },
    '& > .use': { margin: '10px 0 0', lineHeight: '22px' },
  },
  padding: '14px 12px 14px 18px',
  background: role('paper'),
  '& > .head': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 12, alignItems: 'center', '& b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 }, '& > div > small': { display: 'flex', alignItems: 'center', gap: 8 } },
  // 状态有颜色，也有字
  '& .dot': { flex: 'none', width: 8, height: 8, borderRadius: corner.joint, background: role('outline'), '&[data-state=ready]': { background: role('chart-3') }, '&:is([data-state=replace],[data-state=storage])': { background: role('error') } },
  '& > .use': { margin: '6px 6px 0 0' },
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
  [onPhone]: {
    gridTemplateColumns: 'minmax(0,1fr) auto',
    padding: '14px 0 0',
    gap: '10px 8px',
    '& input': { fontSize: typeSize.body, scrollMarginBlock: 70 },
    '& > .wide:last-child': { marginTop: -6 },
    '@container pane (max-width:315px)': { gridTemplateColumns: 'minmax(0,1fr)' },
  },
  [theme.breakpoints.down(420)]: { gridTemplateColumns: 'minmax(0,1fr)' },
}))

const SERVICES = {
  openrouter: { keys: 'https://openrouter.ai/settings/keys', it: openrouter },
  deepgram: { keys: 'https://console.deepgram.com/', it: deepgram },
} as const
type Id = keyof typeof SERVICES

/** 一个服务：填密钥、连上以后看用了多少、断开 */
function KeyRow({ id, desktop = false }: { id: Id; desktop?: boolean }) {
  const { t } = useTranslation(['settings', 'common'])
  const { keys, it } = SERVICES[id]
  const service = NAMES[id]
  const connection = useStore(it.connection)
  const { state, tail, usage, problem } = connection
  const status = keyStatus(connection)
  const request = useRef<AbortController | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const disconnectButton = useRef<HTMLButtonElement>(null)
  const cancel = () => {
    setConfirm(false)
    requestAnimationFrame(() => disconnectButton.current?.focus({ preventScroll: true }))
  }
  useLayoutEffect(() => {
    const stop = () => request.current?.abort()
    const unsubscribe = useSettingsView.subscribe((s) => {
      if (!s.keyShortcut && (!s.open || s.section !== 'keys')) stop()
    })
    window.addEventListener('pagehide', stop)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [asking, setAsking] = useState(false)
  const [wrong, setWrong] = useState<KeyProblem | null>(null)

  const forget = () => {
    request.current?.abort()
    request.current = null
    setAsking(false)
    setOpen(false)
    setTyped('')
    setWrong(null)
  }
  const connect = async () => {
    if (!typed.trim() || asking) return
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
    else forget()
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
    if (result.ok) toast(t('keys.disconnected', { service }), { label: t('common:action.undo'), run: () => void background(result.value, { area: 'settings', level: 'error', code: 'keys.failed' }) })
  }
  const on = state === 'on'
  const limit = usage?.limit ?? null
  return (
    <Row data-testid={ids.settings.key} data-id={id} data-state={state}>
      <div className="head">
        <div>
          <b>{service}</b>
          <small>
            <i className="dot" data-state={status} />
            <span>
              {t(`keys.state.${status}`)}
              {on && ` · ${t('keys.tail', { tail })}`}
            </span>
          </small>
        </div>
        {saving ? (
          <small role="status">{t('keys.saving')}</small>
        ) : on && !open ? (
          !confirm && (
            <Button ref={disconnectButton} testId={ids.settings.keyDisconnect} data-id={id} onClick={() => (desktop ? setConfirm(true) : void disconnect())}>
              {t('keys.disconnect')}
            </Button>
          )
        ) : (
          <Button testId={ids.settings.keyEnter} data-id={id} variant={open ? 'text' : 'tonal'} disabled={state === 'loading'} onClick={() => (open ? forget() : setOpen(true))}>
            {open ? t('common:action.cancel') : t('keys.enter')}
          </Button>
        )}
      </div>
      <small className="use">{t(`keys.${id}.use`)}</small>
      {confirm && on && !open && (
        <fieldset
          className="used"
          style={{ border: 0, minWidth: 0, margin: 0 }}
          aria-label={t('desktop.remove', { service })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              cancel()
            }
          }}
        >
          <b>{t('desktop.remove', { service })}</b>
          <small>{t('desktop.impact')}</small>
          <div>
            <Button testId={ids.settings.keyCancel} autoFocus data-id={id} onClick={cancel}>
              {t('common:action.cancel')}
            </Button>
            <Button
              testId={ids.settings.keyConfirm}
              data-id={id}
              variant="filled"
              color="error"
              onClick={() => {
                setConfirm(false)
                void disconnect()
              }}
            >
              {t('keys.disconnect')}
            </Button>
          </div>
        </fieldset>
      )}
      {on && !open && problem === 'unknown' && (
        <Button testId={ids.settings.keyEnter} data-id={id} variant="tonal" onClick={() => setOpen(true)}>
          {t('keys.replace')}
        </Button>
      )}
      {problem && !open && (
        <div className="used">
          <small className={problem === 'unknown' ? 'wrong' : ''}>{t(`keys.later.${problem}`, { service })}</small>
          {problem !== 'unknown' && (
            <Button testId={ids.settings.retryKey} data-id={id} onClick={() => void it.refresh()}>
              {t('common:action.retry')}
            </Button>
          )}
        </div>
      )}
      {status === 'ready' && usage && (
        <div className="used">
          {limit !== null && <Bar percent={limit > 0 ? (usage.used / limit) * 100 : 100} />}
          <small>{limit === null ? t('keys.noLimit', { used: usage.used, service }) : t('keys.used', { used: usage.used, limit })}</small>
        </div>
      )}
      {open && (
        <Entry>
          <Field
            testId={ids.settings.keyInput}
            label={t('keys.field', { service })}
            hideLabel
            autoFocus
            type="password"
            value={typed}
            disabled={saving}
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
          <Button testId={ids.settings.keyConnect} variant="filled" disabled={!typed.trim() || asking} onClick={() => void connect()}>
            {saving ? t('keys.saving') : asking ? t('keys.asking') : t('keys.connect')}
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
export function KeySettings({ phone = false, desktop = false }: { phone?: boolean; desktop?: boolean }) {
  const { t } = useTranslation('settings')
  return (
    <>
      <Lead sx={phone ? { mb: 0 } : undefined}>{t('keys.lead')}</Lead>
      <WindowsInsecure />
      {desktop ? (
        <KeyGrid>
          <KeyRow id="openrouter" desktop />
          <KeyRow id="deepgram" desktop />
        </KeyGrid>
      ) : (
        <Card>
          <KeyRow id="openrouter" />
          <KeyRow id="deepgram" />
        </Card>
      )}
      <FootNote sx={phone ? { display: 'flex', alignItems: 'flex-start', gap: '8px', borderTop: rule, paddingTop: '16px', textWrap: 'balance' } : { mt: 4 }}>
        {phone && <Icon name="shield" size={20} />}
        {t('keys.note')}
      </FootNote>
    </>
  )
}
const KeyGrid = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))',
  gap: 18,
  alignItems: 'start',
  '& > div': { background: role('surface-container-low'), padding: 20, borderRadius: corner.panel },
  '& .head b': { fontSize: typeSize.subtitle },
  '& .use': { marginTop: 12, paddingTop: 12, borderTop: '1px solid ' + role('outline-variant') },
})
