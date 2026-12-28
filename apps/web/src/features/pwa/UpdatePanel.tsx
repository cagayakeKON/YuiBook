import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { checkUpdates, isDesktop, type UpdateState, updateNow, updates } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, Dialog } from '../../ui/index.ts'

const Card = styled('section')({
  marginBlock: '20px 12px',
  padding: '18px 20px',
  borderRadius: radius.field,
  background: role('surface-container-low'),
  color: role('on-surface'),
  '& h3': { margin: '0 0 12px', fontSize: typeSize.body, fontWeight: 600 },
  '& dl': { margin: 0, display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr)', rowGap: 6 },
  '& dd': { margin: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' },
})
const Detail = styled('div')({ fontSize: typeSize.caption, lineHeight: 1.6, color: role('on-surface-variant'), overflowWrap: 'anywhere', '& p': { marginBlock: '10px 4px' }, '& progress': { display: 'block', width: '100%', accentColor: role('primary') } })
const Actions = styled('div')({ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: 12 })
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
      {s.target && <p>{typeof note === 'string' && note.trim() ? note.slice(0, 500) : t('update.notes')}</p>}
      {s.total ? <p>{s.stage === 'downloading' ? t('update.progress', { done: mb(s.bytes ?? 0), total: mb(s.total) }) : t('update.size', { size: mb(s.total) })}</p> : null}
      {s.stage === 'downloading' && s.total ? <progress max={s.total} value={s.bytes ?? 0} aria-label={t('update.downloading')} /> : null}
      <p>{s.stage === 'ready' && !s.total ? t('update.webReady') : s.stage === 'installing' && isDesktop() ? t('update.installingDesktop') : t(`update.${s.stage}`)}</p>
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
      {(dialog || wifi || ready) && (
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
  // 阅读时设置是一扇窗。就在这扇窗里点的更新，不能把它自己当成没做完的编辑；填过的内容另外检查
  return (
    <Card data-testid={ids.pwa.updatePanel} data-update-hold="" aria-label={t('update.title')}>
      <h3>{t('update.title')}</h3>
      <dl>
        <dt>{t('update.currentVersion')}</dt>
        <dd>{s.current || t('update.unknown')}</dd>
        <dt>{t('update.latest')}</dt>
        <dd>{s.latest || t('update.unknown')}</dd>
      </dl>
      <Status state={s} />
      <Actions>
        <Button variant="tonal" testId={ids.pwa.check} disabled={['saving', 'installing', 'verifying'].includes(s.stage)} busy={s.stage === 'checking'} onClick={() => void checkUpdates()}>
          {t('update.check')}
        </Button>
        <Choice state={s} />
      </Actions>
    </Card>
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
