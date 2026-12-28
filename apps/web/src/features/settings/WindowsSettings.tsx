import type { DesktopSettings, DesktopStorage } from '@yuibook/shared/desktop'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { attempt } from '../../errors.ts'
import { desktop, secretsReady } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { Button, FootNote, Notice, Switch, toast } from '../../ui/index.ts'
import { Block, Card, Group, Line } from './parts.tsx'

const failure = { area: 'settings', level: 'warning', code: 'app.capability' } as const
/** 按下的组合写成系统认识的样子。只有 Shift 的会挡住打字，不收 */
export function comboOf(e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'code'>): string | null {
  const key = /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1[0-2])))$/.exec(e.code)
  if (!key || e.metaKey || !(e.ctrlKey || e.altKey)) return null
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key[1] ?? key[2] ?? key[3]].filter(Boolean).join('+')
}

/** 只有 Windows 桌面版才有的几项。浏览器和安卓里什么也不画 */
export function WindowsSettings({ part }: { part: 'app' | 'storage' }) {
  if (!desktop()) return null
  return part === 'app' ? <AppPart /> : <StoragePart />
}
function AppPart() {
  const { t } = useTranslation('settings')
  const [now, set] = useState<DesktopSettings | null>(null)
  const [listening, listen] = useState(false)
  useEffect(() => {
    void attempt(async () => set((await desktop()?.settingsRead()) ?? null), failure)
  }, [])
  if (!now) return null
  const save = (change: { quickLookup?: { on: boolean; keys: string }; notifications?: boolean }) => void attempt(async () => set((await desktop()?.settingsWrite(change)) ?? now), { ...failure, visible: true })
  const { on, keys, problem } = now.quickLookup
  return (
    <Block data-testid={ids.windows.panel}>
      <Group>{t('windows.title')}</Group>
      <Card>
        <Line title={t('windows.notifications')} hint={t('windows.notificationsHint')}>
          <Switch testId={ids.windows.notifications} label={t('windows.notifications')} checked={now.notifications} onChange={(notifications) => save({ notifications })} />
        </Line>
        <Line title={t('windows.mini')} hint={t('windows.miniHint')}>
          <Button testId={ids.windows.mini} variant="tonal" onClick={() => void attempt(async () => desktop()?.mini({ open: true }), failure)}>
            {t('windows.miniOpen')}
          </Button>
        </Line>
        <Line title={t('windows.quick')} hint={t('windows.quickHint')}>
          <Switch testId={ids.windows.quick} label={t('windows.quick')} checked={on} onChange={(next) => save({ quickLookup: { on: next, keys } })} />
        </Line>
        {on && (
          <Line title={t('windows.keys')} hint={problem === 'taken' ? <span role="alert">{t('windows.keysTaken')}</span> : t('windows.keysHint')}>
            <Button
              testId={ids.windows.keys}
              data-state={problem || 'ready'}
              variant="tonal"
              pressed={listening}
              onClick={() => listen(!listening)}
              onBlur={() => listen(false)}
              onKeyDown={(e) => {
                if (!listening || e.key === 'Tab') return
                e.preventDefault()
                e.stopPropagation()
                const combo = comboOf(e.nativeEvent)
                if (combo) save({ quickLookup: { on, keys: combo } })
                if (combo || e.key === 'Escape') listen(false)
              }}
            >
              {listening ? t('windows.keysListening') : keys.replaceAll('+', ' + ')}
            </Button>
          </Line>
        )}
      </Card>
    </Block>
  )
}
function StoragePart() {
  const { t } = useTranslation('settings')
  const [now, set] = useState<DesktopStorage | null>(null)
  const [busy, wait] = useState(false)
  useEffect(() => {
    void attempt(async () => set((await desktop()?.storageInfo()) ?? null), failure)
  }, [])
  if (!now) return null
  const change = async (how: 'cachePick' | 'cacheReset' | 'cacheClear') => {
    wait(true)
    const done = await attempt(async () => set((await desktop()?.[how]()) ?? now), { ...failure, message: t('windows.cacheFailed') })
    wait(false)
    if (done.ok && how === 'cacheClear') toast(t('windows.cacheCleared'))
  }
  return (
    <Block>
      <Group>{t('windows.title')}</Group>
      <Card>
        <Line title={t('windows.library')} hint={t('windows.librarySize', { size: now.library })} />
        <Line
          data-testid={ids.windows.cache}
          title={t('windows.cache')}
          hint={
            <>
              {t('windows.cacheSize', { size: now.cache, free: now.free })}
              <br />
              <bdi>{now.cacheDir}</bdi>
            </>
          }
        >
          <span>
            <Button testId={ids.windows.cacheReveal} disabled={busy} onClick={() => void attempt(async () => desktop()?.cacheReveal(), failure)}>
              {t('windows.cacheReveal')}
            </Button>
            <Button testId={ids.windows.cacheMove} disabled={busy} onClick={() => void change('cachePick')}>
              {t('windows.cacheMove')}
            </Button>
            {now.custom && (
              <Button testId={ids.windows.cacheReset} disabled={busy} onClick={() => void change('cacheReset')}>
                {t('windows.cacheReset')}
              </Button>
            )}
            <Button testId={ids.windows.cacheClear} disabled={busy} onClick={() => void change('cacheClear')}>
              {t('windows.cacheClear')}
            </Button>
          </span>
        </Line>
      </Card>
    </Block>
  )
}
/** 没有登录时说清楚：浏览器里的书不会自己过来，要靠账号同步，哪些只留在这台电脑上 */
export function WindowsSync() {
  const { t } = useTranslation('settings')
  return desktop() ? (
    <FootNote data-testid={ids.windows.sync} sx={{ mt: 1 }}>
      {t('windows.sync')}
    </FootNote>
  ) : null
}
/** 系统不能加密时，密钥和登录都不存，在填写的地方说明原因 */
export function WindowsInsecure() {
  const { t } = useTranslation('settings')
  return secretsReady() ? null : (
    <Notice testId={ids.windows.insecure} bad title={t('windows.title')}>
      {t('windows.insecure')}
    </Notice>
  )
}
