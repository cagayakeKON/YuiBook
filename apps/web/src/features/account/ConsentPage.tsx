import { styled } from '@mui/material/styles'
import { type AppAsked, type AppScope, appScopes, usualScopes } from '@yuibook/shared'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consent } from '../../data/apps.ts'
import { isNetwork, type NetworkTrouble, type Trouble, troubleOf } from '../../data/sync/server.ts'
import { attempt } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, CheckRow, Field, Notice, Wordmark } from '../../ui/index.ts'
import { whyNot } from './words.ts'

const inlineFailure = { area: 'account', level: 'error', code: 'account.failed', visible: true } as const
type View = { at: 'loading' } | { at: 'signIn' } | { at: 'ask'; asked: AppAsked } | { at: 'failed'; why: 'stale' | 'unknown' | NetworkTrouble }
const NAMES = { 'records:read': 'read', 'records:add': 'add', 'records:edit': 'edit', 'text:read': 'text' } as const

const Root = styled('main')({ height: '100%', overflow: 'auto', display: 'grid', placeItems: 'center', padding: 'max(24px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))' })
const Sheet = styled('form')({
  width: 'min(100%, 460px)',
  padding: 28,
  borderRadius: radius.outer,
  background: role('surface-container-low'),
  '--field-ground': role('paper'),
  '& > h1': { fontSize: typeSize.titleLarge, lineHeight: '32px', fontWeight: 500, textWrap: 'balance', overflowWrap: 'anywhere', marginTop: 20 },
  '& > p': { fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere', marginTop: 6 },
  '& > p + p': { marginTop: 14 },
})
const Scopes = styled('div')({ display: 'grid', gap: 2, margin: '18px 0 14px', borderRadius: radius.inner, overflow: 'hidden', '& > label': { padding: '12px 14px', borderRadius: radius.joint, background: role('paper') } })
/** 说明。上面是卡片或者提醒，离开一点 */
const Terms = styled('p')({ '&&': { marginTop: 14 } })
const Wrong = styled('p')({ minHeight: 24, '&&': { color: role('error'), fontSize: typeSize.caption, lineHeight: '20px', marginTop: 12 } })
const Actions = styled('div')({ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 20 })

/**
 * 外面的 AI 来连接时打开的一页：没有登录就先登录，再问允许什么。
 * 自己一页，不打开本机的书，也不换这台设备上用的账号。
 */
export function ConsentPage({ search }: { search: string }) {
  const { t } = useTranslation('apps')
  const { t: account } = useTranslation('account')
  const query = search.replace(/^\?/, '')
  const [view, setView] = useState<View>({ at: 'loading' })
  const [scopes, setScopes] = useState<readonly AppScope[]>([])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [wrong, setWrong] = useState<Trouble | null>(null)
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)

  const failed = useCallback((trouble: Trouble) => setView(trouble === 'signedOut' ? { at: 'signIn' } : { at: 'failed', why: isNetwork(trouble) ? trouble : 'stale' }), [])
  const look = useCallback(async () => {
    const said = new URLSearchParams(query)
    if (said.has('error') || !said.has('client_id')) return setView({ at: 'failed', why: said.get('error') === 'unknown_app' ? 'unknown' : 'stale' })
    const result = await attempt(() => consent.ask(query), inlineFailure)
    if (!result.ok) return failed(troubleOf(result.error))
    const asked = result.value
    setScopes(usualScopes.filter((s) => asked.scopes.includes(s)))
    setView({ at: 'ask', asked })
  }, [query, failed])
  useEffect(() => void look(), [look])

  /** 做的时候按钮转圈。跳走的一直转着 */
  const doing = async (which: 'yes' | 'no', work: () => Promise<unknown>) => {
    if (busy) return
    setBusy(which)
    setWrong(null)
    const result = await attempt(work, inlineFailure)
    if (result.ok && result.value === 'leaving') return
    if (!result.ok) {
      const trouble = troubleOf(result.error)
      if (view.at === 'signIn') setWrong(trouble)
      else failed(trouble)
    }
    setBusy(null)
  }
  const answer = (allow: boolean) =>
    doing(allow ? 'yes' : 'no', async () => {
      location.assign(await consent.answer(query, allow, allow ? scopes : []))
      return 'leaving'
    })
  const closed = view.at === 'ask' && !view.asked.open
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (view.at === 'signIn') void doing('yes', () => consent.signIn(email.trim(), password).then(look))
    else if (view.at === 'failed') void doing('yes', look)
    else if (closed) void doing('yes', () => consent.open().then(look))
    else if (scopes.length) void answer(true)
  }
  const deny = (label: string) => (
    <Button testId={ids.consent.no} busy={busy === 'no'} disabled={busy === 'yes'} onClick={() => void answer(false)}>
      {label}
    </Button>
  )
  const go = (label: string, off = false) => (
    <Button testId={view.at === 'ask' && !closed ? ids.consent.yes : ids.consent.submit} variant="filled" type="submit" busy={busy === 'yes'} disabled={off || busy === 'no'}>
      {label}
    </Button>
  )

  if (view.at === 'loading') return <Root data-testid={ids.consent.page} data-state="loading" />
  return (
    <Root data-testid={ids.consent.page} data-state={closed ? 'closed' : view.at}>
      <Sheet noValidate onSubmit={submit}>
        <Wordmark />
        {view.at === 'signIn' && (
          <>
            <h1>{t('signIn.title')}</h1>
            <p>{t('signIn.lead')}</p>
            <Field testId={ids.consent.email} label={account('email')} type="email" name="email" autoComplete="username" autoFocus value={email} onChange={setEmail} />
            <Field testId={ids.consent.password} label={account('password')} type="password" name="password" autoComplete="current-password" value={password} onChange={setPassword} />
            <Wrong role="alert" data-testid={ids.consent.status} data-state={wrong ?? 'idle'}>
              {wrong && whyNot(wrong, account)}
            </Wrong>
            <Actions>{go(account('signIn.submit'), !email.trim() || !password)}</Actions>
          </>
        )}
        {view.at === 'failed' && (
          <>
            <h1>{t('failed.title')}</h1>
            <p data-testid={ids.consent.status} data-state={view.why}>
              {view.why === 'unknown' || view.why === 'stale' ? t(`failed.${view.why}`) : whyNot(view.why, account)}
            </p>
            {view.why !== 'unknown' && view.why !== 'stale' && <Actions>{go(t('failed.again'))}</Actions>}
          </>
        )}
        {view.at === 'ask' && closed && (
          <>
            <h1>{t('closed.title')}</h1>
            <p>{t('closed.lead', { name: view.asked.name })}</p>
            <Actions>
              {deny(t('closed.no'))}
              {go(t('closed.yes'))}
            </Actions>
          </>
        )}
        {view.at === 'ask' && !closed && (
          <>
            <h1>{t('ask.title', { name: view.asked.name })}</h1>
            <p data-testid={ids.consent.who} data-id={view.asked.site ?? 'here'}>
              {t('ask.who', { site: view.asked.site ?? t('ask.here'), email: view.asked.email })}
            </p>
            <Scopes>
              {appScopes
                .filter((s) => view.asked.scopes.includes(s))
                .map((s) => (
                  <CheckRow key={s} testId={ids.consent.scope} id={s} title={t(`ask.${NAMES[s]}`)} detail={t(`ask.${NAMES[s]}Hint`)} checked={scopes.includes(s)} onChange={(on) => setScopes((all) => appScopes.filter((x) => (x === s ? on : all.includes(x))))} />
                ))}
            </Scopes>
            {view.asked.site === null && (
              <Notice testId={ids.consent.local} title={t('ask.here')}>
                {t('ask.local')}
              </Notice>
            )}
            <Terms>
              {view.asked.company ? t('ask.sent', { company: view.asked.company }) : t('ask.leaves')}
              {t('ask.safe')}
            </Terms>
            <Actions>
              {deny(t('ask.no'))}
              {go(busy === 'yes' ? t('ask.going', { name: view.asked.name }) : t('ask.yes'), !scopes.length)}
            </Actions>
          </>
        )}
      </Sheet>
    </Root>
  )
}
