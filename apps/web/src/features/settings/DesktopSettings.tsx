import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { useSync } from '../../data/sync/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { openrouter } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { corner, hitArea, raised, role, typeSize, wellColor } from '../../theme/index.ts'
import { Icon, IconButton, type IconName, Page, Pressable, useBackLayer, useSlide } from '../../ui/index.ts'
import { UpdatePanel } from '../pwa/index.ts'
import { AccountSettings } from './AccountSettings.tsx'
import { DesktopAppearance } from './DesktopAppearance.tsx'
import { Diagnostics, useLogStatus } from './Diagnostics.tsx'
import { KeySettings } from './KeySettings.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import { PwaLink } from './PwaSettings.tsx'
import { StoredContent } from './StoredContent.tsx'
import { type Section, showSection, showStored, useSettingsView } from './store.ts'
import { UsageSettings } from './UsageSettings.tsx'
import { useSettingsAlert } from './useAttention.ts'
import { useUsage } from './useUsage.ts'
import { WindowsSettings } from './WindowsSettings.tsx'

const Area = styled('div')({
  maxWidth: 1140,
  marginInline: 'auto',
  container: 'pane / inline-size',
  '& h2': { fontSize: typeSize.subtitle, fontWeight: 600, lineHeight: '28px' },
})
const Head = styled('header')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 14,
  marginBottom: 12,
  '& h1': { fontSize: typeSize.heading, lineHeight: '40px', fontWeight: 650 },
  '& button': { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, maxWidth: '68%', paddingInline: 10, marginRight: -8, gap: 7, borderRadius: corner.surface, fontSize: typeSize.captionSmall, color: role('on-surface-variant') },
  '& button[data-alert]': { color: role('error') },
})
const Categories = styled('nav')({
  display: 'flex',
  gap: 2,
  // 第一类的图标和下面的内容对齐。指着时的底色是圆角的一块，不碰到下面的线
  marginInline: -12,
  marginBottom: 24,
  paddingBottom: 6,
  position: 'relative',
  '&::before': { content: '""', position: 'absolute', inset: 'auto 12px 0', height: 1, background: role('outline-variant') },
  '& button': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flex: '0 1 auto',
    minHeight: 44,
    minWidth: 44,
    gap: 7,
    borderRadius: corner.control,
    padding: '6px 12px',
    fontSize: typeSize.bodySmall,
    fontWeight: 500,
    lineHeight: '21px',
    textAlign: 'center',
    textWrap: 'balance',
    color: role('on-surface-variant'),
  },
  '& button[aria-current]': { color: role('primary'), fontWeight: 600 },
  '& button[aria-current]::after': { content: '""', position: 'absolute', inset: 'auto 12px -6px', height: 3, borderRadius: corner.joint, background: role('primary') },
  '& button[data-alert]::before': { content: '""', position: 'absolute', right: 1, top: 8, width: 7, height: 7, borderRadius: '50%', background: role('error') },
  '& small': { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' },
  // 放不下时才两头撑开，把宽度用满
  '@container pane (max-width:960px)': { justifyContent: 'space-between', gap: 0, marginInline: -8, '&::before': { insetInline: 8 }, '& button': { paddingInline: 8 }, '& button[aria-current]::after': { insetInline: 6 } },
  '@container pane (max-width:760px)': {
    '& button': { fontSize: typeSize.caption, paddingInline: 4 },
    '& button[aria-current]::after': { insetInline: 3 },
    '& svg': { display: 'none' },
  },
  '@container pane (max-width:570px)': {
    gap: 0,
    '& button': { fontSize: typeSize.captionSmall, paddingInline: 3 },
    '&:lang(en)': { display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr 1fr .95fr 1.27fr .9fr' },
  },
})
const Title = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 18, '&[data-detail]': { justifyContent: 'start', marginLeft: -10 } })
const Options = styled('div')({
  display: 'flex',
  gap: 2,
  padding: 4,
  background: wellColor,
  borderRadius: corner.outer,
  isolation: 'isolate',
  '& button': { position: 'relative', borderRadius: corner.surfaceLarge, padding: '0 16px', minHeight: 36, fontSize: typeSize.bodySmall, fontWeight: 500, color: role('on-surface-variant'), ...hitArea(4, 0) },
  // 和别处的分段选择一样：选中的是浮起来的白底
  '& button[aria-pressed=true]': { color: role('on-surface'), '&::before': raised },
})
type Tab = Exclude<Section, 'keys'> | 'stored'
type Detail = { title: string; body: ReactNode; onBack(): void }
const choose = (id: Tab) => (id === 'stored' ? showStored() : showSection(id))
function SyncStatus({ alert }: { alert: string | undefined }) {
  const { t } = useTranslation('settings')
  const here = useAccount((s) => s.here)
  const { working, at, trouble, waiting, held } = useSync()
  const status = !here ? 'signedOut' : trouble === 'offline' ? 'offline' : working ? 'syncing' : waiting || held || trouble ? 'pending' : at === null ? 'syncing' : 'synced'
  return (
    <Pressable data-testid={ids.settings.syncStatus} data-alert={alert ? '' : undefined} onClick={() => showSection('account')}>
      <Icon name={alert ? 'warning' : !here ? 'user' : status === 'synced' ? 'cloudDone' : status === 'offline' ? 'cloudPause' : 'cloudRetry'} size={18} />
      {alert ?? t(`phone.home.${status}`)}
      <Icon name="chevronRight" size={16} />
    </Pressable>
  )
}
function UsagePage() {
  const usage = useUsage()
  return <UsageSettings usage={usage} desktop />
}
export function DesktopSettings({ detail }: { detail: Detail | undefined }) {
  const { t } = useTranslation(['settings', 'common'])
  const { section, picking, managing, tidying, pwaOpen } = useSettingsView()
  const alert = useSettingsAlert()
  const logs = useLogStatus(t('logs.none'))
  const current: Tab = tidying && section !== 'usage' ? 'stored' : section === 'keys' ? 'models' : (section ?? 'look')
  const sub = tidying && current === 'stored' && !pwaOpen ? undefined : detail
  const scroll = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const services = useRef<HTMLDivElement>(null)
  useSlide(services, section === 'keys')
  const returnTo = useRef<{ top: number; key: string; name: string } | null>(null)
  const tabs: { id: Tab; name: string; icon: IconName; status?: { text: string; bad: boolean } | undefined }[] = [
    { id: 'look', name: t('desktop.look'), icon: 'palette' },
    { id: 'models', name: t('phone.groups.ai'), icon: 'spark' },
    { id: 'usage', name: t('phone.home.usageTitle'), icon: 'chart' },
    { id: 'account', name: t('phone.home.accountTitle'), icon: 'user', status: alert ? { text: alert, bad: true } : undefined },
    { id: 'stored', name: t('desktop.storage'), icon: 'storage' },
    { id: 'diagnostics', name: t('common:diagnostics.title'), icon: 'logs', status: logs },
    { id: 'updates', name: t('section.updates'), icon: 'retry' },
  ]
  useEffect(() => {
    for (const service of [openrouter, deepgram]) void service.refresh()
  }, [])
  useBackLayer(!!sub, () => sub?.onBack())
  // 点了撤销后，焦点可能还在提示条上，或已经回到 body。
  useEffect(() => {
    if (!sub) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      const el = event.target
      if (!(el instanceof Element) || !(el === document.body || scroll.current?.contains(el) || el.closest('[data-toast-room]'))) return
      event.preventDefault()
      sub.onBack()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [sub])
  const key = pwaOpen ? 'pwa' : (picking ?? managing ?? (sub ? 'tidy' : (section ?? current)))
  const last = useRef(key)
  useLayoutEffect(() => {
    const root = scroll.current
    if (!root || last.current === key) return
    last.current = key
    const target = returnTo.current
    if (back.current) back.current.focus({ preventScroll: true })
    else if (target?.key === key && !root.querySelector('nav :focus')) {
      const entry = root.querySelector<HTMLElement>(`[data-return="${target.name}"]`)
      returnTo.current = null
      if (entry) {
        root.scrollTop = target.top
        entry.focus({ preventScroll: true })
        return
      }
    }
    root.scrollTop = 0
  }, [key])
  const pages = {
    look: (
      <>
        <DesktopAppearance />
        <WindowsSettings part="app" />
      </>
    ),
    updates: <UpdatePanel />,
    models: section === 'keys' ? <KeySettings desktop /> : <ModelSettings desktop />,
    usage: <UsagePage />,
    account: <AccountSettings desktop />,
    stored: (
      <>
        <StoredContent desktop />
        <WindowsSettings part="storage" />
        <PwaLink />
      </>
    ),
    diagnostics: <Diagnostics />,
  }
  return (
    <Page
      testId={ids.settings.page}
      scrollRef={scroll}
      data-page=""
      data-desktop=""
      onClickCapture={(e) => {
        const el = e.target as HTMLElement
        const name = el.closest<HTMLElement>('[data-return]')?.dataset.return
        if (!sub && name && scroll.current) returnTo.current = { top: scroll.current.scrollTop, key, name }
        else if (el.closest('nav,header')) returnTo.current = null
      }}
    >
      <Area>
        <Head>
          <h1>{t('title')}</h1>
          <SyncStatus alert={alert} />
        </Head>
        <Categories aria-label={t('title')}>
          {tabs.map(({ id, name, icon, status }, i) => (
            <Pressable
              key={id}
              data-testid={ids.settings.section}
              data-id={id}
              aria-current={id === current ? 'true' : undefined}
              data-alert={status?.bad ? '' : undefined}
              title={status?.text}
              onClick={() => choose(id)}
              onKeyDown={(event) => {
                const next = ({ ArrowLeft: (i + tabs.length - 1) % tabs.length, ArrowRight: (i + 1) % tabs.length, Home: 0, End: tabs.length - 1 } as Record<string, number>)[event.key]
                if (next === undefined) return
                const target = tabs[next]
                if (!target) return
                event.preventDefault()
                const button = event.currentTarget.parentElement?.children[next] as HTMLElement | undefined
                choose(target.id)
                button?.focus({ preventScroll: true })
              }}
            >
              <Icon name={icon} size={18} />
              {name}
              {status && <small>{status.text}</small>}
            </Pressable>
          ))}
        </Categories>
        {sub ? (
          <>
            <Title data-detail="">
              <IconButton ref={back} testId={ids.settings.back} icon="back" label={t('common:action.back')} onClick={sub.onBack} />
              <h2>{sub.title}</h2>
            </Title>
            {sub.body}
          </>
        ) : (
          <>
            {current !== 'look' && (
              <Title>
                <h2>{tabs.find((tab) => tab.id === current)?.name}</h2>
                {current === 'models' && (
                  <Options ref={services}>
                    <Pressable data-testid={ids.settings.services} data-id="models" aria-pressed={section !== 'keys'} onClick={() => showSection('models')}>
                      {t('desktop.models')}
                    </Pressable>
                    <Pressable data-testid={ids.settings.modelKeys} aria-pressed={section === 'keys'} onClick={() => showSection('keys')}>
                      {t('phone.keys.serviceKeys')}
                    </Pressable>
                  </Options>
                )}
              </Title>
            )}
            {pages[current]}
          </>
        )}
      </Area>
    </Page>
  )
}
