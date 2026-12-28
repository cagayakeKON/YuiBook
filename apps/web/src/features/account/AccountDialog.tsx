import { styled } from '@mui/material/styles'
import { email as emailFormat, PASSWORD_MIN } from '@yuibook/shared'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { changePassword, checkLink, codeIn, giveUp, keepHere, type Own, openLink, settle, signIn, signOut, startEmpty, useAccount } from '../../data/account.ts'
import { hasOwnServer, hostOf } from '../../data/connection.ts'
import type { Who } from '../../data/space.ts'
import { troubleOf } from '../../data/sync/server.ts'
import { handleFailure } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, Dialog, Field, toast } from '../../ui/index.ts'
import { accountDialog, type Start, serverDialog } from './store.ts'
import { type Wrong, whyNot } from './words.ts'

type Step = Start | { at: 'join'; code: string } | { at: 'reset'; code: string; email: string } | { at: 'keep'; who: Who; own: Own }
// 不管有没有话说都占着一行，说出来时按钮不会往下跳。离上下近一点，空着时才不显得是漏了东西
const Status = styled('p')({ minHeight: 20, margin: '4px 0 -10px', fontSize: typeSize.caption, lineHeight: '20px', color: role('error'), textWrap: 'pretty' })
/** 邮箱和密码会交给哪一台 */
const Target = styled('p')({ marginTop: 8, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), overflowWrap: 'anywhere', '& > b': { fontWeight: 500, color: role('on-surface') } })

/** 登录、注册、重设密码、改密码、退出，都在这一个弹窗里，一步一步走 */
export function AccountDialog() {
  const { value, session, open } = accountDialog.use()
  return value ? <Steps key={session} start={value} open={open} /> : null
}
function Steps({ start, open }: { start: Start; open: boolean }) {
  const { t } = useTranslation(['account', 'common'])
  const server = useAccount((s) => s.server)
  const [step, setStep] = useState<Step>(start)
  const [email, setEmail] = useState(start.at === 'signIn' ? (start.email ?? '') : '')
  const [password, setPassword] = useState('')
  const [now, setNow] = useState('')
  const [code, setCode] = useState(start.at === 'code' ? (start.code ?? '') : '')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<Wrong | null>(null)
  const [visible, show] = useState(false)
  const [help, expand] = useState(false)
  const fields = { email: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null), now: useRef<HTMLInputElement>(null), code: useRef<HTMLInputElement>(null) }
  const field = wrong === 'emailRequired' || wrong === 'email' || wrong === 'taken' ? 'email' : wrong === 'wrongNow' || wrong === 'nowRequired' ? 'now' : wrong === 'link' || wrong === 'foreign' || wrong === 'whole' ? 'code' : wrong === 'passwordRequired' || wrong === 'wrong' || wrong === 'short' ? 'password' : null
  const control = field ? fields[field] : null
  useEffect(() => {
    if (wrong) control?.current?.focus()
  }, [control, wrong])
  // 换了服务器再回来的，刚才说的不对就不算了
  const wasAt = useRef(server)
  useEffect(() => {
    if (wasAt.current === server) return
    wasAt.current = server
    setWrong(null)
  }, [server])
  const min = PASSWORD_MIN

  const go = (next: Step) => {
    setWrong(null)
    setPassword('')
    show(false)
    expand(false)
    setStep(next)
  }
  const done = (text: string) => {
    accountDialog.close()
    if (!('inline' in start && start.inline)) toast(text)
  }
  /** 做的时候按钮转圈，不行就说为什么。还在重新打开页面的，一直转着 */
  const doing = async (work: () => Promise<'moving' | undefined>) => {
    if (busy) return
    setBusy(true)
    setWrong(null)
    try {
      if ((await work()) === 'moving') return
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('space.')) {
        handleFailure(e, { area: 'account', level: 'critical', code: 'storage.space' })
        setBusy(false)
        return
      }
      if (e instanceof Error && e.message === 'storage.unsaved') {
        setBusy(false)
        return
      }
      handleFailure(e, { area: 'account', level: 'error', code: 'account.failed', visible: true })
      const trouble = troubleOf(e)
      setWrong(trouble === 'wrong' && step.at === 'password' ? 'wrongNow' : trouble)
    }
    setBusy(false)
  }
  const arrive = async (who: Who) => {
    const next = await settle(who)
    if (next === 'moving') return next
    if (next === 'done') done(t('signIn.done', { email: who.email }))
    else go({ at: 'keep', who, own: next })
    return undefined
  }
  const given = codeIn(code)
  const check = async () => {
    // 别的服务器发的，或者看不出是谁发的，不发出去
    if (given.from || given.whole) return setWrong(given.from ? 'foreign' : 'whole')
    await doing(async () => {
      const link = await checkLink(given.code)
      go(link.kind === 'invite' ? { at: 'join', code: given.code } : { at: 'reset', code: given.code, email: link.email })
      return undefined
    })
  }
  // 从链接打开的，直接往下走
  const opened = useRef(false)
  useEffect(() => {
    if (start.at !== 'code' || !start.code || opened.current) return
    opened.current = true
    void check()
  })

  /** 桌面版还没有选服务器：登录不知道发给谁，先去选，选好回到这里 */
  const unset = !server && !hasOwnServer
  const choose = () => {
    accountDialog.close()
    serverDialog.open({ back: true })
  }
  const submit = () => {
    if (unset && (step.at === 'signIn' || step.at === 'join' || step.at === 'reset')) return choose()
    if ((step.at === 'signIn' || step.at === 'join') && !email.trim()) return setWrong('emailRequired')
    if ((step.at === 'signIn' || step.at === 'join') && !emailFormat.safeParse(email.trim()).success) return setWrong('email')
    if (step.at === 'password' && !now) return setWrong('nowRequired')
    if ((step.at === 'signIn' || step.at === 'join' || step.at === 'reset' || step.at === 'password') && !password) return setWrong('passwordRequired')
    if ((step.at === 'join' || step.at === 'reset' || step.at === 'password') && password.length < min) return setWrong('short')
    if (step.at === 'code') return void (given.code && check())
    void doing(async () => {
      if (step.at === 'signIn') return arrive(await signIn(email.trim(), password))
      if (step.at === 'join') return arrive(await openLink(step.code, password, email.trim()))
      if (step.at === 'reset') return arrive(await openLink(step.code, password))
      if (step.at === 'keep') {
        await keepHere(step.who)
        done(t('signIn.done', { email: step.who.email }))
      } else if (step.at === 'password') {
        await changePassword(now, password)
        done(t('change.done'))
      } else return signOut()
      return undefined
    })
  }
  const close = () => {
    if (busy) return
    accountDialog.close()
    // 还没说放不放进去就关掉，当作没有登录
    if (step.at === 'keep') void giveUp()
  }

  const { at } = step
  const text = {
    signIn: { title: t('signIn.title'), lead: undefined, submit: t('signIn.submit') },
    code: { title: t(at === 'code' && step.forgot ? 'code.forgot' : 'code.title'), lead: server ? t('code.whole', { host: hostOf(server) }) : t(at === 'code' && step.forgot ? 'code.forgotLead' : 'code.lead'), submit: t('code.next') },
    join: { title: t('join.title'), lead: t('join.lead'), submit: t('join.submit') },
    reset: { title: t('reset.title'), lead: t('reset.lead'), submit: t('reset.submit') },
    keep: { title: t('keep.title'), lead: at === 'keep' ? t(!step.own.books && !step.own.favorites ? 'keep.personal' : step.own.books && step.own.favorites ? 'keep.both' : step.own.books ? 'keep.books' : 'keep.favorites', { ...step.own }) : undefined, submit: t('keep.yes') },
    password: { title: t('change.title'), lead: t('change.lead'), submit: t('change.submit') },
    leave: { title: t('leave.ask'), lead: t('leave.lead'), submit: t('leave.submit') },
  }[at]
  const status = (
    <Status role="alert" data-testid={ids.account.status} data-state={wrong ?? 'idle'}>
      {wrong && whyNot(wrong, t, given.from ? { from: given.from } : {})}
    </Status>
  )
  const making = at === 'join' || at === 'reset' || at === 'password'
  return (
    <Dialog
      testId={ids.account.dialog}
      open={open}
      size="small"
      title={text.title}
      description={text.lead}
      onClose={close}
      onSubmit={submit}
      extra={
        at === 'signIn' && (
          // 字和上面的输入框对齐，手机上英语的三个按钮也放得下一行
          <Button testId={ids.account.forgot} edge="start" disabled={busy} onClick={() => go({ at: 'code', forgot: true })}>
            {t('signIn.forgot')}
          </Button>
        )
      }
      actions={
        <>
          {at === 'keep' ? (
            <Button testId={ids.account.separate} variant="tonal" disabled={busy} onClick={() => void doing(() => startEmpty(step.who))}>
              {t('keep.no')}
            </Button>
          ) : (
            <Button testId={ids.account.cancel} disabled={busy} onClick={close}>
              {t('common:action.cancel')}
            </Button>
          )}
          <Button testId={ids.account.submit} disabled={at === 'code' && !given.code} variant="filled" type="submit" busy={busy}>
            {busy ? t('waiting') : text.submit}
          </Button>
        </>
      }
    >
      {at !== 'password' && at !== 'leave' && (
        <Target data-testid={ids.server.target} data-id={server || (hasOwnServer ? 'here' : 'none')}>
          {t('server.title')} · <b>{unset ? t('server.none') : hostOf(server)}</b>
          {unset && (
            <Button testId={ids.server.choose} size="small" onClick={choose}>
              {t('server.choose')}
            </Button>
          )}
        </Target>
      )}
      {at === 'keep' && (
        <div style={{ display: 'grid', gap: 12, marginTop: 12, overflowWrap: 'anywhere' }}>
          <strong>{t('keep.target', { email: step.who.email })}</strong>
          <p>{t('keep.scope')}</p>
          <p>{t('keep.ownership')}</p>
        </div>
      )}
      {(at === 'signIn' || at === 'join') && (
        <Field
          inputRef={fields.email}
          error={field === 'email'}
          testId={ids.account.emailInput}
          label={t('email')}
          type="email"
          name="email"
          autoComplete="username"
          autoFocus={!email}
          value={email}
          onChange={(s) => {
            setEmail(s)
            setWrong(null)
          }}
        />
      )}
      {field === 'email' && status}
      {at === 'reset' && <Field testId={ids.account.emailInput} label={t('email')} type="email" name="email" autoComplete="username" readOnly value={step.email} onChange={() => undefined} />}
      {at === 'password' && (
        <Field
          inputRef={fields.now}
          error={field === 'now'}
          testId={ids.account.nowInput}
          label={t('change.now')}
          type={visible ? 'text' : 'password'}
          name="now"
          autoComplete="current-password"
          autoFocus
          value={now}
          onChange={(s) => {
            setNow(s)
            setWrong(null)
          }}
        />
      )}
      {field === 'now' && status}
      {(at === 'signIn' || making) && (
        <Field
          key={making ? 'new' : 'now'}
          testId={ids.account.passwordInput}
          label={at === 'signIn' ? t('password') : t(at === 'password' ? 'change.next' : 'newPassword', { min })}
          inputRef={fields.password}
          error={field === 'password'}
          type={visible ? 'text' : 'password'}
          name="password"
          autoComplete={making ? 'new-password' : 'current-password'}
          autoFocus={at === 'reset' || (at === 'signIn' && !!email)}
          value={password}
          onChange={(s) => {
            setPassword(s)
            setWrong(null)
          }}
        />
      )}
      {field === 'password' && status}
      {(at === 'signIn' || making) && (
        <Button testId={ids.account.displayPassword} edge="start" aria-pressed={visible} size="small" onClick={() => show(!visible)}>
          {t(visible ? 'signIn.hide' : 'signIn.show')}
        </Button>
      )}
      {at === 'code' && (
        <>
          <Field
            testId={ids.account.codeInput}
            inputRef={fields.code}
            error={field === 'code'}
            label={t('code.field')}
            autoFocus
            value={code}
            onChange={(s) => {
              setCode(s)
              setWrong(null)
            }}
          />
          {field === 'code' && status}
          {wrong === 'foreign' && (
            <Button
              testId={ids.server.fromLink}
              edge="start"
              onClick={() => {
                accountDialog.close()
                serverDialog.open({ back: true })
              }}
            >
              {t('server.change')}
            </Button>
          )}
          {step.forgot && (
            <Button testId={ids.account.adminHelp} edge="start" aria-expanded={help} onClick={() => expand(!help)}>
              {t('code.admin')}
            </Button>
          )}
          {help && <p>{t('code.adminHelp')}</p>}
          <Button testId={ids.account.loginBack} disabled={busy} onClick={() => go({ at: 'signIn' })}>
            {t('code.back')}
          </Button>
        </>
      )}
      {((!field && (wrong || (at !== 'keep' && at !== 'leave'))) || (field === 'code' && at !== 'code')) && status}
      {field === 'code' && (at === 'join' || at === 'reset') && (
        <Button
          testId={ids.account.linkAgain}
          onClick={() => {
            setCode('')
            go({ at: 'code', forgot: at === 'reset' })
          }}
        >
          {t('code.again')}
        </Button>
      )}
    </Dialog>
  )
}
