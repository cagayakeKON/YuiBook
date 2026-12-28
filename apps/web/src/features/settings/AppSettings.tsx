import type { AppChange, AppsView, ConnectedApp } from '@yuibook/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { connected } from '../../data/apps.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { Button, Dialog, FootNote, Switch, toast } from '../../ui/index.ts'
import { accountRequest } from '../account/index.ts'
import { Block, Card, Group, Lead, Line, PhoneGroup } from './parts.tsx'
import { RegisterDialog, registerDialog } from './RegisterDialog.tsx'

/** 刚用过的不写“1 分钟前” */
const JUST = 2 * 60_000
/** 先列出这么多次，其余的点了才看 */
const FIRST = 5
const scopes = { 'records:read': 'read', 'records:add': 'add', 'records:edit': 'edit', 'text:read': 'text' } as const

/** 连接的应用：总开关、要填的地址、谁连着、它改了什么 */
export function AppSettings({ phone = false }: { phone?: boolean }) {
  const { t } = useTranslation(['apps', 'common', 'settings'])
  const { t: account } = useTranslation('account')
  const [view, setView] = useState<AppsView | null>(null)
  const [why, setWhy] = useState('')
  const [selected, select] = useState<AppChange | null>(null)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  /** 做一件事，再看现在是什么样 */
  const doing = useCallback(
    async (work: () => Promise<AppsView>) => {
      const result = await accountRequest(work, account, setWhy)
      if (result.ok) {
        setView(result.value)
        setWhy('')
      }
    },
    [account],
  )
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && void doing(connected.view)
    look()
    // 去别的应用里填好地址再回来，马上看得到
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [doing])
  if (!view) return why ? <Lead>{why}</Lead> : null

  const usage = ({ waiting, usedAt, saved, onlyWords, scopes: allowed }: ConnectedApp) => {
    if (waiting) return t('app.waiting')
    const used = usedAt === null ? t('app.never') : Date.now() - usedAt < JUST ? t('app.now') : t('app.at', { at: usedAt })
    const description = t('app.line', { used, saved: saved ? t(onlyWords ? 'app.words' : 'app.add', { count: saved }) : t('app.none') })
    return [description, allowed.map((s) => t(`ask.${scopes[s]}`)).join(' · ')].join(' · ')
  }
  const details = async (id: string) => {
    if (busy) return
    setBusy(true)
    await doing(async () => {
      const current = await connected.page('only', id)
      const item = current.changes.find((change) => change.id === id)
      if (item) select(item)
      else toast(t('change.gone'))
      return view
    })
    setBusy(false)
  }
  const undo = async ({ id, count }: AppChange) => {
    if (busy) return
    setBusy(true)
    await doing(async () => {
      const kept = await connected.undo(id)
      select(null)
      toast(kept ? t('change.kept', { count: kept, undone: count - kept }) : t('change.undone'))
      return connected.view()
    })
    setBusy(false)
  }
  const [tail] = view.changes.slice(-1)
  const older = async () => {
    if (!all) {
      setAll(true)
      return
    }
    if (!tail || busy) return
    setBusy(true)
    await doing(async () => {
      const next = await connected.page('before', tail.id)
      return { ...next, changes: [...view.changes, ...next.changes] }
    })
    setBusy(false)
  }
  const Heading = phone ? PhoneGroup : Group
  // 两个同名的应用才要靠编号分辨，平时不写
  const twins = (change: AppChange) => !!change.app && view.changes.some((other) => other.by === change.by && other.app !== change.app)
  const copy = async () => toast((await copyText(view.address)) ? t('address.copied') : t('common:message.copyFailed'))
  return (
    <>
      {why && <Lead role="alert">{why}</Lead>}
      <Card>
        <Line title={t('door.title')} hint={t('door.hint')}>
          <Switch testId={ids.apps.door} label={t('door.title')} checked={view.open} onChange={(open) => void doing(() => connected.open(open))} />
        </Line>
        {view.open && (
          <Line data-testid={ids.apps.address} data-id={view.address} title={t('address.title')} hint={view.address}>
            <Button testId={ids.apps.copy} variant="tonal" onClick={() => void copy()}>
              {t('address.copy')}
            </Button>
          </Line>
        )}
      </Card>
      {view.open && !view.apps.length && <FootNote sx={{ mt: 3 }}>{t('address.how')}</FootNote>}
      {!view.open && view.apps.length > 0 && <FootNote sx={{ mt: 3 }}>{t('door.off')}</FootNote>}
      {view.apps.length > 0 && (
        <Block>
          <Heading>{t('settings:phone.groups.appAccess')}</Heading>
          <Card>
            {view.apps.map((app) => (
              <Line key={app.id} data-testid={ids.apps.app} data-id={app.name} title={app.name} hint={usage(app)}>
                <Button
                  testId={ids.apps.disconnect}
                  variant="tonal"
                  onClick={() =>
                    void doing(async () => {
                      const left = await connected.disconnect(app.id)
                      toast(t(app.waiting ? 'app.cancelled' : 'app.disconnected', { name: app.name }))
                      return left
                    })
                  }
                >
                  {t(app.waiting ? 'app.cancel' : 'app.disconnect')}
                </Button>
              </Line>
            ))}
          </Card>
        </Block>
      )}
      {view.apps.some((app) => !app.waiting) && <FootNote sx={{ mt: 2 }}>{t('app.reauthorize')}</FootNote>}
      {view.changes.length > 0 && (
        <Block>
          <Heading>{t('settings:phone.groups.appChanges')}</Heading>
          <Card>
            {view.changes.slice(0, all ? undefined : FIRST).map((change) => (
              <Line key={change.id} data-testid={ids.apps.change} data-id={change.kind} title={t(`change.${change.kind}`, { by: change.by, count: change.count })} hint={[twins(change) && change.app?.slice(-8), change.items[0] ?? t('change.unavailable'), t('change.at', { at: change.at })].filter(Boolean).join(' · ')}>
                <Button testId={ids.apps.undo} disabled={busy} onClick={() => void details(change.id)}>
                  {t('change.details')}
                </Button>
              </Line>
            ))}
          </Card>
          {((!all && view.changes.length > FIRST) || (all && view.hasOlder)) && (
            <Button testId={ids.apps.older} edge="start" sx={{ mt: 1 }} onClick={() => void older()}>
              {t('change.older')}
            </Button>
          )}
        </Block>
      )}
      {view.open && (
        <Button testId={ids.apps.manual} edge="start" sx={{ mt: 3 }} onClick={() => registerDialog.open({ done: () => void doing(connected.view) })}>
          {t('manual.open')}
        </Button>
      )}
      {selected && (
        <Dialog
          testId={ids.apps.details}
          size="small"
          open
          title={t(`change.${selected.kind}`, { by: selected.by, count: selected.count })}
          description={t('change.at', { at: selected.at })}
          onClose={() => {
            if (!busy) select(null)
          }}
          actions={
            <>
              <Button testId={ids.apps.back} disabled={busy} onClick={() => select(null)}>
                {t('common:action.cancel')}
              </Button>
              <Button testId={ids.apps.confirm} variant="filled" busy={busy} onClick={() => void undo(selected)}>
                {t('change.confirm')}
              </Button>
            </>
          }
        >
          <ul style={{ overflowWrap: 'anywhere' }}>
            {selected.items.map((item, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同一批次的固定顺序，隐藏内容的摘要可能全部为空。
              <li key={`${selected.id}/${i}`}>{item ?? t('change.unavailable')}</li>
            ))}
          </ul>
          <FootNote sx={{ mt: 3 }}>{t('change.how')}</FootNote>
          {why && <Lead role="alert">{why}</Lead>}
        </Dialog>
      )}
      <RegisterDialog />
    </>
  )
}
