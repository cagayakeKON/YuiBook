import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { checkUpdates, isDesktop, type UpdateState, updateNow, updates } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Button, Dialog, Wordmark } from '../../ui/index.ts'

const Panel = styled('section')({
  maxWidth: 560,
  marginInline: 'auto',
  fontVariantNumeric: 'tabular-nums',
  overflowWrap: 'anywhere',
  color: role('on-surface'),
  '& header': { display: 'grid', justifyItems: 'center', textAlign: 'center', gap: 4, paddingBlock: 'clamp(14px, 5dvh, 48px) 30px' },
  '& img': { marginBottom: 8 },
  '& header p': { margin: 0, fontSize: typeSize.caption, color: role('on-surface-variant') },
  '& dl': { margin: '0 0 10px', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px' },
  '& dt': { fontWeight: 500, fontSize: typeSize.body },
  '& dd': { marginLeft: 'auto', fontSize: typeSize.bodySmall, color: role('on-surface-variant') },
})
const Version = styled('div')({
  borderTop: '1px solid ' + role('outline-variant'),
  paddingBlock: 18,
  display: 'grid',
  gap: 24,
  '@container pane (min-width: 481px)': {
    '&[data-compact]': { gridTemplateColumns: 'minmax(0,1fr) auto', alignItems: 'center' },
    '&[data-compact] dl': { marginBottom: 4 },
    '&[data-compact] dd': { marginLeft: 0 },
  },
})
const Detail = styled('div')({
  display: 'grid',
  gap: 8,
  fontSize: typeSize.bodySmall,
  lineHeight: 1.6,
  color: role('on-surface-variant'),
  overflowWrap: 'anywhere',
  '& p': { margin: 0 },
  '& .notes': { color: role('on-surface'), whiteSpace: 'pre-line' },
  '& progress': { display: 'block', width: '100%', height: 6, border: 0, borderRadius: corner.pill, overflow: 'hidden', accentColor: role('primary') },
  '& progress::-webkit-progress-bar': { background: role('surface-container-highest') },
  '& progress::-webkit-progress-value': { background: role('primary') },
})
const Actions = styled('div')({
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  '@container pane (max-width: 480px)': { '& button': { width: '100%', minHeight: 48 } },
})
const mb = (n: number) => (n / 1048576).toFixed(1)
const postponeKey = 'yuibook.defer.'
const deferred = new Map<string, number>()
export function silenced(target: string, now = Date.now()) {
  let until = deferred.get(target) ?? 0
  try {
    until = Math.max(until, Number(localStorage.getItem(postponeKey + target)) || 0)
  } catch {
    /* 仅本次会话 */
  }
  return until > now
}
function later(target: string) {
  const until = Date.now() + 86400000
  deferred.set(target, until)
  try {
    localStorage.setItem(postponeKey + target, String(until))
  } catch {
    /* 仅本次会话 */
  }
  window.dispatchEvent(new Event('yuibook-later'))
}
function Status({ state: s }: { state: UpdateState }) {
  const { t, i18n } = useTranslation('pwa')
  const note = s.notes?.[i18n.language.startsWith('zh') ? 'zh-Hans' : 'en']
  return (
    <Detail role="status" aria-live="polite" data-state={s.stage}>
      {s.target && <p className="notes">{typeof note === 'string' && note.trim() ? note.slice(0, 500) : t('update.notes')}</p>}
      {s.total ? <p>{s.stage === 'downloading' ? t('update.progress', { done: mb(s.bytes ?? 0), total: mb(s.total) }) : t('update.size', { size: mb(s.total) })}</p> : null}
      {s.stage === 'downloading' && s.total ? <progress max={s.total} value={s.bytes ?? 0} aria-label={t('update.downloading')} /> : null}
      {/* 还没查过时，上面“最新版本”那里已经写着了 */}
      <p hidden={s.stage === 'idle'}>{s.stage === 'ready' && !s.total ? t('update.webReady') : s.stage === 'installing' && isDesktop() ? t('update.installingDesktop') : t(`update.${s.stage}`)}</p>
    </Detail>
  )
}
function Choice({ state: s, dialog = false }: { state: UpdateState; dialog?: boolean }) {
  const { t } = useTranslation('pwa')
  if (!s.target) return null
  const wifi = s.stage === 'wifi'
  const ready = ['ready', 'blocked', 'permission', 'cancelled'].includes(s.stage)
  return (
    <>
      {dialog && (
        <Button testId={ids.pwa.later} onClick={() => later(s.target ?? '')}>
          {t(wifi ? 'update.wait' : 'update.later')}
        </Button>
      )}
      {wifi && (
        <Button testId={ids.pwa.data} variant="filled" onClick={() => void updateNow(true)}>
          {t('update.allow')}
        </Button>
      )}
      {ready && (
        <Button testId={ids.pwa.apply} variant="filled" onClick={() => void updateNow()}>
          {t('update.apply')}
        </Button>
      )}
    </>
  )
}
export function UpdatePanel() {
  const { t } = useTranslation('pwa')
  const s = useStore(updates)
  const busy = ['saving', 'installing', 'verifying', 'preparing', 'downloading', 'checking'].includes(s.stage)
  return (
    <Panel data-testid={ids.pwa.updatePanel} aria-label={t('update.title')} data-update-content="">
      <header>
        <img src="/icons/icon-192.png" width={80} height={80} alt="" />
        <Wordmark />
        <p>
          {t('update.currentVersion')} {s.current || t('update.unknown')}
        </p>
      </header>
      <Version data-compact={s.target ? undefined : ''}>
        <div>
          <dl>
            <dt>{t('update.latest')}</dt>
            <dd>{s.latest || t(s.stage === 'idle' ? 'update.idle' : 'update.unknown')}</dd>
          </dl>
          <Status state={s} />
        </div>
        <Actions>
          <Button variant={s.target ? 'text' : 'tonal'} icon="retry" testId={ids.pwa.check} disabled={busy} busy={s.stage === 'checking'} onClick={() => void checkUpdates()}>
            {t('update.check')}
          </Button>
          <Choice state={s} />
        </Actions>
      </Version>
    </Panel>
  )
}
export function UpdatePrompt({ eligible }: { eligible: boolean }) {
  const { t } = useTranslation('pwa')
  const s = useStore(updates)
  const [shown, show] = useState('')
  useEffect(() => {
    const consider = () => {
      const target = s.target
      const safe = eligible && document.visibilityState === 'visible' && !Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[aria-modal="true"]')).some((el) => !el.querySelector('[data-update-content]')) && !document.activeElement?.matches('input,textarea,[contenteditable=true]')
      if (!target || !safe || silenced(target) || ['installing', 'saving', 'current', 'success'].includes(s.stage)) show('')
      else if (['ready', 'wifi', 'downloading'].includes(s.stage)) show(target)
    }
    consider()
    const observer = new MutationObserver(consider)
    if (eligible && s.target) observer.observe(document.body, { childList: true, subtree: true })
    for (const name of ['visibilitychange', 'focusout']) document.addEventListener(name, consider)
    for (const name of ['storage', 'yuibook-later']) window.addEventListener(name, consider)
    return () => {
      observer.disconnect()
      for (const name of ['visibilitychange', 'focusout']) document.removeEventListener(name, consider)
      for (const name of ['storage', 'yuibook-later']) window.removeEventListener(name, consider)
    }
  }, [eligible, s.stage, s.target])
  if (s.stage === 'saving')
    return (
      <Dialog testId={ids.pwa.applying} size="small" title={t('update.title')} open actions={null} onClose={() => undefined}>
        <div data-update-hold="">
          <Status state={s} />
        </div>
      </Dialog>
    )
  if (!eligible || !shown || shown !== s.target || ['installing', 'success'].includes(s.stage)) return null
  return (
    <Dialog testId={ids.pwa.updateDialog} size="small" title={t('update.headline', { version: s.latest })} open onClose={() => later(shown)} actions={<Choice state={s} dialog />}>
      <div data-update-content="">
        <Status state={s} />
      </div>
    </Dialog>
  )
}
