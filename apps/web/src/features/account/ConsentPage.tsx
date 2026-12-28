import { styled } from '@mui/material/styles'
import { type AppAsked, type AppScope, appScopes, usualScopes } from '@yuibook/shared'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { consent } from '../../data/apps.ts'
import { isNetwork, type NetworkTrouble, type Trouble, troubleOf } from '../../data/sync/server.ts'
import { attempt } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, CheckRow, Email, Field, Notice, Wordmark } from '../../ui/index.ts'
import { whyNot } from './words.ts'

const inlineFailure = { area: 'account', level: 'error', code: 'account.failed', visible: true } as const
type View = { at: 'loading' } | { at: 'signIn' } | { at: 'checked'; asked: AppAsked } | { at: 'ask'; asked: AppAsked } | { at: 'failed'; why: 'stale' | 'unknown' | NetworkTrouble }
const NAMES = { 'records:read': 'read', 'records:add': 'add', 'records:edit': 'edit', 'text:read': 'text' } as const

const Root = styled('main')({ height: '100%', overflow: 'auto', display: 'grid', placeItems: 'center', padding: 'max(24px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))' })
const Sheet = styled('form')({
  width: 'min(100%, 460px)',
  padding: 'clamp(16px,5vw,28px)',
  minWidth: 0,
  overflowWrap: 'anywhere',
  borderRadius: radius.outer,
  background: role('surface-container-low'),
  '--field-ground': role('paper'),
  '& > h1': { fontSize: typeSize.titleLarge, lineHeight: '32px', fontWeight: 500, textWrap: 'balance', wordBreak: 'keep-all', overflowWrap: 'anywhere', marginTop: 20 },
  '& > p': { fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere', marginTop: 6 },
  '& > p + p, & > [role=alert] + p': { marginTop: 14 },
  '& > button + div': { marginTop: 6 },
})
const Scopes = styled('div')({ display: 'grid', gap: 2, margin: '18px 0 14px', borderRadius: radius.inner, overflow: 'hidden', '& > label': { padding: '12px 14px', borderRadius: radius.joint, background: role('paper') } })
/** 说明。上面是卡片或者提醒，离开一点 */
const Terms = styled('p')({ '&&': { marginTop: 14 } })
const Wrong = styled('p')({ minHeight: 24, '&&': { color: role('error'), fontSize: typeSize.caption, lineHeight: '20px', marginTop: 12 } })
/** 离开在左边，要决定的在右边。一行放不下时，“不允许”和“允许”一起换行，不拆开 */
const Actions = styled('div')({ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 20, '& > :first-child': { marginRight: 'auto' }, '& > div': { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 } })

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
  const [help, showHelp] = useState(false)
  const checking = useRef(false)
  const sending = useRef(false)
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)

  const failed = useCallback((trouble: Trouble) => setView(trouble === 'signedOut' ? { at: 'signIn' } : { at: 'failed', why: isNetwork(trouble) ? trouble : 'stale' }), [])
  const look = useCallback(async () => {
    const said = new URLSearchParams(query)
    if (said.has('error') || !said.has('client_id')) return setView({ at: 'failed', why: said.get('error') === 'unknown_app' ? 'unknown' : 'stale' })
    const result = await attempt(() => consent.ask(query), inlineFailure)
    if (!result.ok) return failed(troubleOf(result.error))
    const asked = result.value
    setScopes(usualScopes.filter((s) => asked.scopes.includes(s)))
    setView({ at: checking.current || asked.status !== 'new' ? 'checked' : 'ask', asked })
  }, [query, failed])
  useEffect(() => void look(), [look])

  /** 做的时候按钮转圈。跳走的一直转着 */
  const doing = async (which: 'yes' | 'no', work: () => Promise<unknown>) => {
    if (busy || sending.current) return
    sending.current = true
    setBusy(which)
    setWrong(null)
    const result = await attempt(work, inlineFailure)
    if (result.ok && result.value === 'leaving') return
    if (!result.ok) {
      const trouble = troubleOf(result.error)
      if (view.at === 'signIn') setWrong(trouble)
      else if (view.at === 'ask') {
        checking.current = true
        await look()
      } else failed(trouble)
    }
    sending.current = false
    setBusy(null)
  }
  const answer = (allow: boolean) =>
    doing(allow ? 'yes' : 'no', async () => {
      if (view.at !== 'ask') return
      location.assign(await consent.answer(query, allow, allow ? scopes : [], view.asked))
      return 'leaving'
    })
  const closed = view.at === 'ask' && !view.asked.open
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (view.at === 'signIn') void doing('yes', () => consent.signIn(email.trim(), password).then(look))
    else if (view.at === 'failed') void doing('yes', look)
    else if (view.at === 'ask' && scopes.length) void answer(true)
  }
  const deny = (label: string) => (
    <Button testId={ids.consent.no} busy={busy === 'no'} disabled={busy === 'yes'} onClick={() => void answer(false)}>
      {label}
    </Button>
  )
  const go = (label: string, off = false) => (
    <Button testId={view.at === 'ask' ? ids.consent.yes : ids.consent.submit} variant="filled" type="submit" busy={busy === 'yes'} disabled={off || busy === 'no'}>
      {label}
    </Button>
  )

  const leave = (
    <Button testId={ids.consent.leave} edge="start" disabled={!!busy} onClick={() => location.assign('/')}>
      {t('ask.leave')}
    </Button>
  )
  const permissions = (chosen: AppScope[]) => chosen.map((s) => t(`ask.${NAMES[s]}`)).join(' · ')
  if (view.at === 'loading') return <Root data-testid={ids.consent.page} data-state="loading" />
  return (
    <Root data-testid={ids.consent.page} data-state={view.at}>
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
            <Button testId={ids.consent.help} edge="start" aria-expanded={help} onClick={() => showHelp(!help)}>
              {account('signIn.forgot')}
            </Button>
            {help && <p>{t('signIn.help')}</p>}
            <Actions>
              {leave}
              {go(account('signIn.submit'), !email.trim() || !password)}
            </Actions>
          </>
        )}
        {view.at === 'failed' && (
          <>
            <h1>{t('failed.title')}</h1>
            <p data-testid={ids.consent.status} data-state={view.why}>
              {view.why === 'unknown' || view.why === 'stale' ? t(`failed.${view.why}`) : whyNot(view.why, account)}
            </p>
            {checking.current && <p>{t('failed.uncertain')}</p>}
            <Actions>
              {leave}
              {view.why !== 'unknown' && view.why !== 'stale' && go(t(checking.current ? 'failed.check' : 'failed.again'))}
            </Actions>
          </>
        )}
        {view.at === 'checked' && (
          <>
            <h1>{t('result.title')}</h1>
            <p data-testid={ids.consent.status} data-state={view.asked.status}>
              {t(`result.${view.asked.status}`)}
            </p>
            {view.asked.status !== 'working' && (
              <>
                <p>
                  <Email>{view.asked.email}</Email> · {t(view.asked.open ? 'result.on' : 'result.off')}
                </p>
                <p>
                  {view.asked.name} · {permissions(view.asked.previous) || t('result.none')}
                </p>
                {view.asked.existing.map((old, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同名应用允许重复，本次确认的快照不重排。
                  <p key={`${old.name}/${index}`}>
                    {old.name} · {permissions(old.scopes)}
                  </p>
                ))}
              </>
            )}
            <Actions>
              {leave}
              <Button testId={ids.consent.recheck} disabled={!!busy} onClick={() => void doing('yes', look)}>
                {t('failed.check')}
              </Button>
            </Actions>
          </>
        )}
        {view.at === 'ask' && (
          <>
            <h1>{t('ask.title', { name: view.asked.name })}</h1>
            <p data-testid={ids.consent.who} data-id={view.asked.site ?? 'here'}>
              {t('ask.who', { site: view.asked.site ?? t('ask.here') })} <Email>{view.asked.email}</Email>
            </p>
            {view.asked.site === null && (
              <Notice testId={ids.consent.local} title={t('ask.here')}>
                {t('ask.local')}
              </Notice>
            )}
            <p>{view.asked.company ? t('ask.sent', { company: view.asked.company }) : t('ask.leaves')}</p>
            {closed && (
              <div data-testid={ids.consent.restore} style={{ marginBlock: 14 }}>
                <strong>{t('closed.title')}</strong>
                <p>{t(view.asked.existing.length ? 'closed.restore' : 'closed.none')}</p>
                {view.asked.existing.map((old, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同名应用允许重复，本次确认的快照不重排。
                  <p key={`${old.name}/${index}`}>
                    {old.name} · {permissions(old.scopes)}
                  </p>
                ))}
              </div>
            )}
            {!!view.asked.previous.length && <p>{t('ask.replace', { permissions: permissions(view.asked.previous) })}</p>}
            <p>{t('ask.choose')}</p>
            {view.asked.scopes.includes('records:add') && (
              <Button testId={ids.consent.addOnly} edge="start" disabled={!!busy} onClick={() => setScopes(['records:add'])}>
                {t('ask.only')}
              </Button>
            )}
            <Scopes>
              {appScopes
                .filter((s) => view.asked.scopes.includes(s))
                .map((s) => (
                  <CheckRow key={s} testId={ids.consent.scope} id={s} title={t(`ask.${NAMES[s]}`)} detail={t(`ask.${NAMES[s]}Hint`)} checked={scopes.includes(s)} onChange={(on) => !busy && setScopes((all) => appScopes.filter((x) => (x === s ? on : all.includes(x))))} />
                ))}
            </Scopes>
            <Terms>{t('ask.safe')}</Terms>
            <Actions>
              {leave}
              <div>
                {deny(t('ask.no'))}
                {go(busy === 'yes' ? t('ask.going', { name: view.asked.name }) : t(closed ? 'closed.yes' : 'ask.yes'), !scopes.length)}
              </div>
            </Actions>
          </>
        )}
      </Sheet>
    </Root>
  )
}
