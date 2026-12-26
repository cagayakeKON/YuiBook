import { bookRecord } from '@yuibook/shared'
import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Providers } from '../app/Providers.tsx'
import { Rail } from '../app/Rail.tsx'
import { useAccount } from '../data/account.ts'
import { dataStore, setSettings } from '../data/index.ts'
import { useCloud, useSync } from '../data/sync/index.ts'
import { AccountDialog } from '../features/account/index.ts'
import { ImportDialog, openImport } from '../features/import/index.ts'
import { PwaProvider, StandaloneHint } from '../features/pwa/index.ts'
import { SettingsDialog, SettingsPage } from '../features/settings/index.ts'
import { PhoneSettingsPage } from '../features/settings/phone/PhoneSettingsPage.tsx'
import { startI18n } from '../i18n/index.ts'
import { createPwaController, detectInstallEnvironment, type PwaController } from '../platform/index.ts'

let activePwa: { controller: PwaController; target: EventTarget } | null = null
let activeRoot: Root | null = null

function mountInRoot(node: ReactNode) {
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  activeRoot?.unmount()
  activeRoot = createRoot(root)
  activeRoot.render(node)
}

function makeTestPwa(options: { userAgent: string; maxTouchPoints?: number; standalone?: boolean; swEnabled?: boolean; probeOk?: boolean; updateReady?: boolean }) {
  activePwa?.controller.dispose()
  const target = new EventTarget()
  const env = detectInstallEnvironment({
    userAgent: options.userAgent,
    maxTouchPoints: options.maxTouchPoints ?? 0,
    standaloneMedia: Boolean(options.standalone),
    navigatorStandalone: Boolean(options.standalone),
    isSecureContext: true,
    protocol: 'https:',
    hostname: 'books.example.org',
  })
  const worker = { state: 'activated' as ServiceWorkerState, postMessage: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined }
  const waitingWorker = options.updateReady ? { ...worker, state: 'installed' as ServiceWorkerState } : null
  const reg = { installing: null, waiting: waitingWorker, active: worker, update: async () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined }
  let probeOk = options.probeOk ?? true
  const controller = createPwaController({
    env,
    swEnabled: options.swEnabled ?? true,
    target,
    doc: document,
    storage: localStorage,
    serviceWorker: {
      controller: worker,
      register: async () => reg,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
    standaloneQuery: null,
    probe: async (_w, mode) => {
      if (mode === 'yuibook-sw-repair') probeOk = true
      return { ok: probeOk, version: 'test', coreCount: 3, cachedCount: probeOk ? 3 : 2 }
    },
  })
  controller.startEarly()
  activePwa = { controller, target }
  return controller
}

export async function mountPwaSafariImport(mode: 'first' | 'existingGuest' | 'existingSigned') {
  await startI18n('zh-Hans')
  localStorage.clear()
  const controller = makeTestPwa({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
    maxTouchPoints: 5,
    standalone: false,
  })
  const ownBook = bookRecord.parse({
    id: 'own-1',
    updatedAt: 1,
    addedAt: 1,
    title: 'My Novel',
    author: '',
    lang: 'ja',
    explainLang: 'zh-Hans',
    chapters: ['c001'],
    look: { seed: ['#5a55a8', 36, 73], shape: 'sunny' },
    cover: { kind: 'title', image: '' },
    sample: false,
  })
  const books = new Map(mode === 'first' ? [] : [['own-1', ownBook]])
  dataStore.setState((s) => ({ ...s, records: { ...s.records, books } }))
  if (mode === 'existingSigned') {
    useAccount.setState({ here: { id: 'u1', email: 'reader@example.com' }, account: null, trouble: null })
    useSync.setState({ at: Date.now(), working: false, trouble: null, waiting: 0, held: 0 })
    useCloud.setState({ books: new Map(), big: new Map(), full: true })
  } else {
    useAccount.setState({ here: null, account: null, trouble: null })
    useCloud.setState({ books: new Map(), big: new Map(), full: false })
  }
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <PwaProvider controller={controller}>
          <ImportDialog />
          <AccountDialog />
        </PwaProvider>
      ),
    },
  ])
  mountInRoot(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
  openImport()
}

export async function mountPwaRailAndSettings(mode: 'desktop' | 'phone') {
  await startI18n('zh-Hans')
  localStorage.clear()
  setSettings({ slimRail: false })
  const controller = makeTestPwa({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    probeOk: false,
    updateReady: true,
  })
  await controller.startOffline()
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <PwaProvider controller={controller}>
          {mode === 'desktop' ? (
            <>
              <Rail />
              <Outlet />
              <SettingsDialog />
            </>
          ) : (
            <PhoneSettingsPage open />
          )}
        </PwaProvider>
      ),
      children: [{ path: 'settings', element: <SettingsPage /> }],
    },
  ])
  mountInRoot(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
}

export function fireInstallPrompt(outcome: 'accepted' | 'dismissed') {
  if (!activePwa) return false
  const event = Object.assign(new Event('beforeinstallprompt'), {
    prompt: async () => undefined,
    userChoice: Promise.resolve({ outcome }),
  })
  activePwa.target.dispatchEvent(event)
  return true
}

export function fireAppInstalled() {
  activePwa?.target.dispatchEvent(new Event('appinstalled'))
}

export function collapseRail() {
  setSettings({ slimRail: true })
}

export async function mountPwaStandaloneHint(standalone: boolean) {
  await startI18n('zh-Hans')
  localStorage.clear()
  const controller = makeTestPwa({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
    standalone,
  })
  const sample = bookRecord.parse({
    id: 'yume',
    updatedAt: 0,
    addedAt: 0,
    title: '夢十夜',
    author: '夏目漱石',
    lang: 'ja',
    explainLang: 'zh-Hans',
    chapters: ['c001'],
    look: { seed: ['#5a55a8', 36, 73], shape: 'sunny' },
    cover: { kind: 'art' },
    sample: true,
  })
  dataStore.setState((s) => ({ ...s, records: { ...s.records, books: new Map([['yume', sample]]) } }))
  useAccount.setState({ here: null, account: null, trouble: null })
  mountInRoot(
    <Providers>
      <PwaProvider controller={controller}>
        <main tabIndex={-1}>
          <StandaloneHint />
        </main>
        <AccountDialog />
      </PwaProvider>
    </Providers>,
  )
}
