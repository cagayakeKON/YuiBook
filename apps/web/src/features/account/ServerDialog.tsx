import { styled } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { builtInServer, type CheckTrouble, checkServer, hasOwnServer, hostOf, isChecked, readServer, type ServerAddress, sampleServer, switchServer } from '../../data/connection.ts'
import { needsSignIn, useSync } from '../../data/sync/index.ts'
import { isNetwork, type Trouble, troubleOf } from '../../data/sync/server.ts'
import { handleFailure } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, Dialog, Email, Field, RadioGroup, RadioOption, toast } from '../../ui/index.ts'
import { accountDialog, serverDialog } from './store.ts'
import { whyNot } from './words.ts'

type Said = { state: 'checking' | 'good' | CheckTrouble | NonNullable<ServerAddress['trouble']>; host: string; url?: string }
type Step = { at: 'edit' } | { at: 'leave'; server: string } | { at: 'stuck'; server: string; why: Trouble }

const Status = styled('p')({ minHeight: 20, marginTop: 12, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere', '&[data-bad]': { color: role('error') }, '&[data-state=good]': { color: role('primary') } })
/** 现在用的是哪一台。和下面正在填的分开，看得出还没有换 */
const Now = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px 12px',
  minHeight: 56,
  margin: '16px 0 8px',
  padding: '8px 8px 8px 16px',
  borderRadius: radius.field,
  background: role('surface-container'),
  '& > p': { flex: '1 1 160px', minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant') },
})
const Hosts = styled('dl')({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr)',
  gap: '6px 16px',
  margin: '12px 0 0',
  padding: '14px 16px',
  borderRadius: radius.field,
  background: role('surface-container'),
  '& > dt': { fontSize: typeSize.caption, lineHeight: '24px', color: role('on-surface-variant') },
  '& > dd': { margin: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
})
/** 窄的时候一起换行，不把取消和确定拆开 */
const Pair = styled('div')({ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginLeft: 'auto' })
const Facts = styled('div')({ display: 'grid', gap: 10, marginTop: 16, fontSize: typeSize.bodySmall, lineHeight: '24px', textWrap: 'pretty', overflowWrap: 'anywhere' })

/** 选同步用哪一台服务器。没有登录也能选；登录着的，换之前说清楚要退出、什么留在本机 */
export function ServerDialog() {
  const { value, session, open } = serverDialog.use()
  return value ? <Editor key={session} open={open} back={value.back ?? false} /> : null
}
function Editor({ open, back }: { open: boolean; back: boolean }) {
  const { t } = useTranslation(['account', 'common'])
  const { here, server, trouble } = useAccount()
  const { waiting } = useSync()
  const [step, setStep] = useState<Step>({ at: 'edit' })
  const [kind, setKind] = useState<'here' | 'custom'>(server || !hasOwnServer ? 'custom' : 'here')
  const [text, setText] = useState(server)
  const [said, setSaid] = useState<Said | null>(null)
  const [wrong, setWrong] = useState<Trouble | null>(null)
  const [moving, setMoving] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  /** 正在试的那一次。改了地址、关掉弹窗，它的结果就不算了 */
  const trial = useRef<AbortController | null>(null)
  const drop = () => {
    trial.current?.abort()
    trial.current = null
  }
  useEffect(() => () => trial.current?.abort(), [])

  const old = server || hasOwnServer ? hostOf(server) : t('server.none')
  /** 恢复默认是换成哪一台。桌面版只有打包时写了服务器才有 */
  const usual = hasOwnServer ? '' : builtInServer
  const checking = said?.state === 'checking'
  const change = (next: () => void) => {
    drop()
    setSaid(null)
    setWrong(null)
    next()
  }
  /** 填的不对就说哪里不对，不联网 */
  const draft = (): string | null => {
    if (kind === 'here') return ''
    const read = readServer(text)
    if (read.server !== undefined) return read.server
    setSaid({ state: read.trouble, host: text.trim().replace(/^https?:\/\//i, '') })
    field.current?.focus()
    return null
  }
  const check = async (next: string): Promise<boolean> => {
    drop()
    const mine = new AbortController()
    trial.current = mine
    const host = hostOf(next)
    setSaid({ state: 'checking', host })
    const { trouble: found, ...more } = await checkServer(next, mine.signal)
    if (mine.signal.aborted) return false
    setSaid({ state: found ?? 'good', host, ...more })
    return !found
  }
  const test = () => {
    const next = draft()
    if (next !== null) void check(next)
  }

  const close = () => {
    if (moving) return
    drop()
    serverDialog.close()
    if (back) accountDialog.reopen()
  }
  /** 真的换。没有换成的，说为什么，都还用原来的 */
  const move = async (next: string, local = false) => {
    if (moving) return
    setMoving(true)
    setWrong(null)
    // 停在说明上太久，刚才试的就不算了，换之前再试一次。不行就回到填地址的地方说为什么
    if (!isChecked(next) && !(await check(next))) {
      setMoving(false)
      return setStep({ at: 'edit' })
    }
    try {
      if ((await switchServer(next, { local })) === 'moving') return
      serverDialog.close()
      toast(t('server.done', { host: hostOf(next) }))
      if (back) accountDialog.reopen()
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('space.')) handleFailure(error, { area: 'account', level: 'critical', code: 'storage.space' })
      else if (!(error instanceof Error && error.message === 'storage.unsaved')) {
        handleFailure(error, { area: 'account', level: 'error', code: 'account.failed', visible: true })
        const why = troubleOf(error)
        if (here && isNetwork(why)) setStep({ at: 'stuck', server: next, why })
        else setWrong(why)
      }
    }
    setMoving(false)
  }
  const save = async (next: string | null) => {
    if (next === null || checking || moving) return
    if (next === server) return close()
    if (!isChecked(next) && !(await check(next))) return
    if (here) setStep({ at: 'leave', server: next })
    else await move(next)
  }
  const submit = () => {
    if (step.at === 'edit') void save(draft())
    else void move(step.server, step.at === 'stuck')
  }

  const cancel = (
    <Button testId={ids.server.cancel} disabled={moving} onClick={close}>
      {t('common:action.cancel')}
    </Button>
  )
  const problem = wrong && (
    <Status role="alert" data-bad="" data-testid={ids.server.status} data-state={wrong}>
      {whyNot(wrong, t, { from: old, host: hostOf(step.at === 'edit' ? server : step.server) })}
    </Status>
  )
  if (step.at !== 'edit') {
    const next = hostOf(step.server)
    const expired = needsSignIn(trouble)
    const stuck = step.at === 'stuck'
    return (
      <Dialog
        testId={ids.server.dialog}
        open={open}
        size="small"
        title={t(stuck ? 'server.stuck.title' : 'server.leave.title')}
        onClose={close}
        onSubmit={submit}
        extra={
          stuck && (
            <Button testId={ids.server.retry} edge="start" disabled={moving} onClick={() => void move(step.server)}>
              {t('server.stuck.retry')}
            </Button>
          )
        }
        actions={
          <Pair>
            {cancel}
            <Button testId={ids.server.confirm} variant="filled" type="submit" busy={moving}>
              {moving ? t('waiting') : t(stuck ? 'server.stuck.submit' : 'server.leave.submit')}
            </Button>
          </Pair>
        }
      >
        <Hosts>
          <dt>{t('server.leave.from')}</dt>
          <dd data-testid={ids.server.from}>{old}</dd>
          <dt>{t('server.leave.to')}</dt>
          <dd data-testid={ids.server.to}>{next}</dd>
        </Hosts>
        <Facts>
          {stuck ? (
            <>
              <p>{t(step.why === 'timeout' ? 'server.stuck.slow' : 'server.stuck.lead', { host: old })}</p>
              <p>{t('server.stuck.session', { host: old })}</p>
            </>
          ) : (
            <p>
              {t('server.leave.lead')} <Email>{here?.email ?? ''}</Email>
            </p>
          )}
          <p data-testid={ids.server.unsent} data-id={waiting}>
            {waiting ? t(stuck || expired ? 'server.leave.kept' : 'server.leave.unsent', { count: waiting }) : t('server.leave.sent')}
          </p>
          {!stuck && <p>{t('server.leave.stays')}</p>}
        </Facts>
        {problem}
      </Dialog>
    )
  }
  const bad = !!said && said.state !== 'checking' && said.state !== 'good'
  return (
    <Dialog
      testId={ids.server.dialog}
      open={open}
      size="small"
      title={t('server.title')}
      description={t(hasOwnServer ? 'server.lead' : 'server.leadApp')}
      onClose={close}
      onSubmit={submit}
      extra={
        <Button testId={ids.server.test} edge="start" disabled={checking || moving} onClick={test}>
          {t('server.test')}
        </Button>
      }
      actions={
        <Pair>
          {cancel}
          <Button testId={ids.server.save} variant="filled" type="submit" busy={checking || moving}>
            {t('common:action.save')}
          </Button>
        </Pair>
      }
    >
      <Now>
        <p data-testid={ids.server.now} data-id={server || (hasOwnServer ? 'here' : 'none')}>
          <small>{t('server.now')}</small>
          {old}
        </p>
        {(hasOwnServer || usual) && server !== usual && (
          <Button testId={ids.server.reset} edge="start" size="small" disabled={checking || moving} onClick={() => change(() => void save(usual))}>
            {t('server.reset')}
          </Button>
        )}
      </Now>
      {hasOwnServer && (
        <RadioGroup label={t('server.title')} value={kind} onChange={(next) => change(() => setKind(next))}>
          <RadioOption testId={ids.server.choice} value="here" title={t('server.here')} detail={hostOf('')} />
          <RadioOption testId={ids.server.choice} value="custom" title={t('server.custom')} detail={t('server.customHint')} />
        </RadioGroup>
      )}
      {kind === 'custom' && (
        <Field testId={ids.server.address} label={t('server.address')} inputRef={field} error={bad} type="url" name="server" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={300} autoFocus={!server} placeholder={sampleServer} value={text} onChange={(next) => change(() => setText(next))} />
      )}
      {problem || (
        <Status role={bad ? 'alert' : 'status'} data-bad={bad ? '' : undefined} data-testid={ids.server.status} data-state={said?.state ?? 'idle'}>
          {said && t(`server.said.${said.state}`, { host: said.host, url: said.url, origin: location.origin, example: sampleServer })}
        </Status>
      )}
    </Dialog>
  )
}
