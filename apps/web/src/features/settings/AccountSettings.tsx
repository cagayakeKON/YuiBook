import { styled } from '@mui/material/styles'
import type { Device } from '@yuibook/shared'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { refreshAccount, signOutDevice, useAccount } from '../../data/account.ts'
import { hasOwnServer, hostOf } from '../../data/connection.ts'
import { booksElsewhere, useData } from '../../data/index.ts'
import { needsSignIn, syncNow, useCloud, useConflicts, useSync } from '../../data/sync/index.ts'
import { isNetwork } from '../../data/sync/server.ts'
import { queue } from '../../engine/queue/index.ts'
import { describeJob } from '../../i18n/job.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, dismissNotice, Email, FootNote, IconButton, Notice, toast } from '../../ui/index.ts'
import { accountDialog, accountRequest, serverDialog, whyNot } from '../account/index.ts'
import { CloudSummary } from './CloudSettings.tsx'
import { Block, Card, Group, Line, onPhone, PhoneGroup, StatusMark, TapLine } from './parts.tsx'
import { PhoneIcon } from './phone/icons.tsx'
import { manage } from './store.ts'
import { WindowsSync } from './WindowsSettings.tsx'

/** 没有登录：先说现在就能读，再说登录多了什么。登录是主要的，邀请链接在旁边 */
const Guest = styled('div')({
  [onPhone]: {
    padding: '8px 0 4px',
    background: 'transparent',
    '& > h3': { display: 'flex', alignItems: 'center', gap: 12, fontSize: typeSize.titleSmall, fontWeight: 600, marginBottom: 16 },
    '& > p + p': { marginTop: 6 },
    '& > div': { marginTop: 20 },
  },
  padding: '20px 18px 14px',
  borderRadius: radius.field,
  background: role('paper'),
  '& > h3': { fontSize: typeSize.subtitle, lineHeight: '26px', fontWeight: 500, marginBottom: 6 },
  '& > p': { maxWidth: '40em', fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: '4px 8px', marginTop: 18 },
})
const Identity = styled('span')({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  '& > span': { minWidth: 0, fontSize: typeSize.bodyLarge, fontWeight: 600 },
  '& small': { display: 'block', fontSize: typeSize.caption, fontWeight: 400, color: role('on-surface-variant') },
})
/** 刚用过。服务器五分钟才记一次，太细了不准 */
const JUST = 6 * 60_000

/** 设置里的“账号”：没有登录时说清楚有什么用；登录以后看设备、改密码、退出 */
export function AccountSettings({ phone = false, desktop = false }: { phone?: boolean; desktop?: boolean }) {
  const { t } = useTranslation(['account', 'apps', 'common', 'settings'])
  const { here, account, trouble } = useAccount()
  const full = useCloud((s) => s.full)
  useEffect(() => void refreshAccount(), [])
  useEffect(() => {
    if (here) dismissNotice(t('signIn.done', { email: here.email }))
  }, [here, t])
  if (!here)
    return (
      <>
        <Guest>
          <h3>
            {phone && (
              <StatusMark>
                <PhoneIcon name="person" size={25} />
              </StatusMark>
            )}
            {t('out.title')}
          </h3>
          <p>{t('out.lead')}</p>
          <p>{t('out.gain')}</p>
          <div>
            <Button testId={ids.account.signIn} variant="filled" size="large" onClick={() => accountDialog.open({ at: 'signIn', inline: true })}>
              {t('signIn.title')}
            </Button>
            <Button testId={ids.account.haveCode} size="large" onClick={() => accountDialog.open({ at: 'code', inline: true })}>
              {t('out.code')}
            </Button>
          </div>
        </Guest>
        {phone && <PhoneGroup>{t('settings:phone.groups.sync')}</PhoneGroup>}
        <Card sx={{ mt: phone ? 2 : 3 }}>
          <ServerLine phone={phone} />
        </Card>
        <FootNote sx={{ mt: 2 }}>{t('out.keys')}</FootNote>
        <WindowsSync />
      </>
    )
  const expired = needsSignIn(trouble)
  const copyEmail = async () => toast((await copyText(here.email)) ? t('common:message.copied') : t('common:message.copyFailed'))
  return (
    <>
      <Card data-testid={ids.account.email} data-id={here.email}>
        <Line
          title={
            phone ? (
              <Identity>
                <StatusMark>
                  <PhoneIcon name="person" size={24} />
                </StatusMark>
                <span>
                  <Email>{here.email}</Email>
                  {account?.admin && <small>{t('admin')}</small>}
                </span>
              </Identity>
            ) : (
              <Email>{here.email}</Email>
            )
          }
          {...(!phone && account?.admin && { hint: t('admin') })}
        >
          {phone ? (
            <IconButton testId={ids.account.copyEmail} label={t('copyEmail')} size="medium" icon="copy" iconSize={20} onClick={copyEmail} />
          ) : (
            <Button testId={ids.account.copyEmail} icon="copy" onClick={copyEmail}>
              {t('copyEmail')}
            </Button>
          )}
        </Line>
        <SyncLine expired={expired} />
        <ServerLine phone={phone} />
      </Card>
      <Elsewhere />
      {desktop && !expired && <CloudSummary key={here.id} />}
      {expired && (
        <Notice
          testId={ids.account.notice}
          title={t('expired')}
          bad
          action={
            <Button testId={ids.account.again} variant="tonal" onClick={() => accountDialog.open({ at: 'signIn', email: here.email, inline: true })}>
              {t('signIn.title')}
            </Button>
          }
        >
          {t('again')}
        </Notice>
      )}
      {account && (
        <Block>
          <Group>{t('devices.title')}</Group>
          <Card>
            {account.devices.map((d, index) => (
              <DeviceLine key={d.id} device={d} index={index + 1} />
            ))}
          </Card>
        </Block>
      )}
      {phone && <PhoneGroup>{t('settings:phone.groups.manageAccount')}</PhoneGroup>}
      <Card sx={{ mt: phone ? 0 : 6 }}>
        {!expired && <TapLine testId={ids.account.cloud} icon={phone && <PhoneIcon name="cloud" />} title={t('cloud.title')} hint={t(full ? 'cloud.full' : 'cloud.hint')} returnTo="manage:cloud" onClick={() => manage('cloud')} />}
        {!expired && <TapLine testId={ids.apps.open} icon={phone && <PhoneIcon name="link" />} title={t('apps:title')} hint={t('apps:hint')} returnTo="manage:apps" onClick={() => manage('apps')} />}
        {account?.admin && <TapLine testId={ids.account.people} icon={phone && <PhoneIcon name="person" />} title={t('people.title')} hint={t('people.hint')} returnTo="manage:people" onClick={() => manage('people')} />}
        {!expired && <TapLine testId={ids.account.change} icon={phone && <PhoneIcon name="key" />} title={t('change.title')} onClick={() => accountDialog.open({ at: 'password' })} />}
        <TapLine testId={ids.account.leave} title={t('leave.title')} bad onClick={() => accountDialog.open({ at: 'leave' })} />
      </Card>
    </>
  )
}
/** 登录和同步用哪一台服务器。没有登录也看得到、能改 */
function ServerLine({ phone }: { phone: boolean }) {
  const { t } = useTranslation('account')
  const server = useAccount((s) => s.server)
  return <TapLine testId={ids.server.open} icon={phone && <PhoneIcon name="globe" />} title={t('server.title')} hint={server || hasOwnServer ? t(server ? 'server.customAt' : 'server.hereAt', { host: hostOf(server) }) : t('server.none')} onClick={() => serverDialog.open({})} />
}
/** 上次什么时候同步、有没有没交上去的。平时别处都不显示，只有这里看得到 */
function SyncLine({ expired }: { expired: boolean }) {
  const { t } = useTranslation(['account', 'jobs'])
  const { at, working, trouble, waiting: queued, held } = useSync()
  const { t: tasks, i18n } = useTranslation('jobs')
  const uploads = Object.values(useStore(queue.jobs)).filter((job) => job.kind === 'upload' && job.state !== 'done')
  const paused = uploads.filter((job) => queue.canResume(job))
  const active = uploads.find((job) => job.state === 'running')
  const canContinue = !expired && !trouble && paused.length > 0
  const sync = () => {
    if (canContinue) for (const job of paused) queue.resume(job.id)
    void syncNow()
  }
  const items = useConflicts((s) => s.items)
  const waiting = Math.max(0, queued - items.filter((i) => i.mark !== undefined).length)
  const status = () => {
    if (expired) return waiting ? t('sync.expired', { count: waiting }) : t('sync.stopped')
    if (canContinue) return t('sync.uploadPaused', { count: paused.length })
    if (active && !trouble) {
      const { label, detail } = describeJob(active, tasks, i18n.language)
      return [label, detail].filter(Boolean).join(' · ')
    }
    if (working || (at === null && !trouble && !waiting && !held && !items.length)) return t('sync.working')
    if (trouble && isNetwork(trouble) && trouble !== 'offline') return [whyNot(trouble, t), waiting ? t('sync.pending', { count: waiting }) : t('sync.later')].join(' ')
    if (trouble) {
      const kind = trouble !== 'offline' ? 'failed' : navigator.onLine ? 'unreachable' : 'offline'
      return waiting ? t(`sync.${kind}Waiting`, { count: waiting }) : t(`sync.${kind}`)
    }
    if (held && !waiting) return t('sync.held', { count: held })
    if (waiting) return t('sync.pending', { count: waiting })
    if (items.length) return t('sync.conflicts', { count: items.length })
    return Date.now() - (at ?? 0) < 60_000 ? t('sync.now') : t('sync.at', { at })
  }
  return (
    <Line data-testid={ids.account.sync} data-id={expired ? 'expired' : (trouble ?? (waiting || held || items.length ? 'pending' : at === null ? 'working' : 'done'))} title={t('sync.title')} hint={status()}>
      {!expired && (
        <Button testId={ids.account.syncNow} variant="tonal" disabled={working} onClick={sync}>
          {canContinue ? t('sync.resumeUpload') : t('sync.button')}
        </Button>
      )}
    </Line>
  )
}
/** 还没有到这台设备上的 */
function Elsewhere() {
  const { t } = useTranslation('account')
  const books = useData(booksElsewhere)
  const { items, choose } = useConflicts()
  const held = useSync((s) => (s.waiting || s.trouble ? s.held : 0))
  return (
    <>
      {books > 0 && (
        <FootNote data-testid={ids.account.elsewhere} sx={{ mt: 3 }}>
          {t('sync.elsewhere', { count: books })}
        </FootNote>
      )}
      {items.length > 0 && <FootNote data-testid={ids.account.conflicts}>{t('sync.choose')}</FootNote>}
      {items.map((item) => {
        const describe = (value: unknown) => {
          if (value === null) return t('sync.deleted')
          const data = item.kind === 'files' ? (value as { data: unknown }).data : value
          return data instanceof Blob || data instanceof ArrayBuffer ? t('sync.bytes', { size: data instanceof Blob ? data.size : data.byteLength }) : JSON.stringify(data).slice(0, 180)
        }
        const select = async (local: boolean) => {
          await accountRequest(() => choose(item, local), t)
        }
        return (
          <div key={item.id} style={{ overflowWrap: 'anywhere' }}>
            <FootNote>{item.key}</FootNote>
            <FootNote>
              {t('sync.local')} · {describe(item.mine)}
            </FootNote>
            <FootNote>
              {t('sync.remote')} · {describe(item.theirs)}
            </FootNote>
            <Button testId={ids.account.useLocal} onClick={() => void select(true)}>
              {t('sync.useLocal')}
            </Button>
            <Button testId={ids.account.useRemote} onClick={() => void select(false)}>
              {t('sync.useRemote')}
            </Button>
          </div>
        )
      })}
      {held > 0 && (
        <FootNote data-testid={ids.account.held} sx={{ mt: 3 }}>
          {t('sync.held', { count: held })}
        </FootNote>
      )}
    </>
  )
}
function DeviceLine({ device: { id, kind, current, seenAt }, index }: { device: Device; index: number }) {
  const { t } = useTranslation('account')
  const name = t('devices.number', { device: t(`devices.${kind}`), index })
  const hint = [current ? t('devices.current') : Date.now() - seenAt < JUST ? t('devices.now') : '', t('devices.activity', { at: seenAt })].filter(Boolean).join(' · ')
  const remove = async () => {
    const result = await accountRequest(() => signOutDevice(id), t)
    if (result.ok) toast(t('devices.removed', { device: name }))
  }
  return (
    <Line data-testid={ids.account.device} data-id={kind} title={name} hint={hint}>
      {!current && (
        <Button testId={ids.account.deviceRemove} variant="tonal" onClick={() => void remove()}>
          {t('devices.leave', { name })}
        </Button>
      )}
    </Line>
  )
}
