import type { AppChange, AppsView, ConnectedApp } from '@yuibook/shared'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { connected } from '../../data/apps.ts'
import { troubleOf } from '../../data/sync/server.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { Button, FootNote, Switch, toast } from '../../ui/index.ts'
import { whyNot } from '../account/index.ts'
import { Block, Card, Lead, Line } from './parts.tsx'
import { RegisterDialog, registerDialog } from './RegisterDialog.tsx'

/** 刚用过的不写“1 分钟前” */
const JUST = 2 * 60_000
/** 先列出这么多次，其余的点了才看 */
const FIRST = 5

/** 连接的应用：总开关、要填的地址、谁连着、它改了什么 */
export function AppSettings() {
  const { t } = useTranslation(['apps', 'common'])
  const { t: account } = useTranslation('account')
  const [view, setView] = useState<AppsView | null>(null)
  const [why, setWhy] = useState('')
  const [all, setAll] = useState(false)
  /** 做一件事，再看现在是什么样 */
  const doing = useCallback(
    async (work: () => Promise<AppsView>) => {
      try {
        setView(await work())
        setWhy('')
      } catch (e) {
        const text = whyNot(troubleOf(e), account)
        setWhy(text)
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

  const usage = ({ waiting, usedAt, saved, onlyWords }: ConnectedApp) => {
    if (waiting) return t('app.waiting')
    const used = usedAt === null ? t('app.never') : Date.now() - usedAt < JUST ? t('app.now') : t('app.at', { at: usedAt })
    return t('app.line', { used, saved: saved ? t(onlyWords ? 'app.words' : 'app.add', { count: saved }) : t('app.none') })
  }
  const undo = ({ id }: AppChange) =>
    doing(async () => {
      const kept = await connected.undo(id)
      toast(kept ? t('change.kept', { count: kept }) : t('change.undone'))
      return connected.view()
    })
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
          <Card>
            {view.apps.map((app) => (
              <Line key={app.id} data-testid={ids.apps.app} data-id={app.name} title={app.name} hint={usage(app)}>
                <Button
                  testId={ids.apps.disconnect}
                  variant="tonal"
                  onClick={() =>
                    void doing(async () => {
                      const left = await connected.disconnect(app.id)
                      toast(t('app.disconnected', { name: app.name }))
                      return left
                    })
                  }
                >
                  {t('app.disconnect')}
                </Button>
              </Line>
            ))}
          </Card>
        </Block>
      )}
      {view.changes.length > 0 && (
        <Block>
          <Card>
            {view.changes.slice(0, all ? undefined : FIRST).map((change) => (
              <Line key={change.id} data-testid={ids.apps.change} data-id={change.kind} title={t(`change.${change.kind}`, { by: change.by, count: change.count })} hint={t('change.at', { at: change.at })}>
                <Button testId={ids.apps.undo} variant="tonal" onClick={() => void undo(change)}>
                  {t('change.undo')}
                </Button>
              </Line>
            ))}
          </Card>
          {!all && view.changes.length > FIRST && (
            <Button testId={ids.apps.older} sx={{ mt: 1 }} onClick={() => setAll(true)}>
              {t('change.older')}
            </Button>
          )}
        </Block>
      )}
      {view.open && (
        <Button testId={ids.apps.manual} sx={{ mt: 3, ml: -1.5 }} onClick={() => registerDialog.open({ done: () => void doing(connected.view) })}>
          {t('manual.open')}
        </Button>
      )}
      <RegisterDialog />
    </>
  )
}
