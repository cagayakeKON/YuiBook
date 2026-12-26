import type { UiLanguage } from '@yuibook/locales'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Providers } from '../app/Providers.tsx'
import { Shell } from '../app/Shell.tsx'
import { useAccount } from '../data/account.ts'
import { type Job, setSettings } from '../data/index.ts'
import { useCloud, useSync } from '../data/sync/index.ts'
import { queue } from '../engine/queue/index.ts'
import { SettingsDialog, SettingsPage } from '../features/settings/index.ts'
import { startI18n } from '../i18n/index.ts'
import { paths } from '../navigation.ts'

let activeRoot: Root | null = null

/** 真的外壳、导航和设置弹窗，栏目里面是空的。从收藏开始，看得出关上设置以后有没有换栏目 */
export async function mountRail(lang: UiLanguage) {
  await startI18n(lang)
  setSettings({ slimRail: false })
  setTrouble('none')
  setJob(null)
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  activeRoot?.unmount()
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Shell />
            <SettingsDialog />
          </>
        ),
        children: [
          { path: paths.shelf, element: <main /> },
          { path: paths.favorites, element: <main /> },
          { path: paths.lookup, element: <main /> },
          { path: paths.settings, element: <SettingsPage desktop={<main />} /> },
        ],
      },
    ],
    { initialEntries: [paths.favorites] },
  )
  activeRoot = createRoot(root)
  activeRoot.render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  )
}

/** 账号和同步的几种样子。offline 是平常的断网，不该提醒 */
export function setTrouble(kind: 'none' | 'expired' | 'full' | 'failed' | 'offline') {
  useAccount.setState({ here: { id: 'u1', email: 'reader@example.com' }, account: null, trouble: kind === 'expired' ? 'signedOut' : null })
  useCloud.setState({ books: new Map(), big: new Map(), full: kind === 'full' })
  useSync.setState({ at: 1, working: false, trouble: kind === 'failed' ? 'protocol' : kind === 'offline' ? 'offline' : null, waiting: 0, held: 0 })
}

export function setJob(state: 'running' | 'failed' | null) {
  const job: Job = { id: 'align/yume', kind: 'align', bookId: 'yume', state: state ?? 'done', done: 56, total: 100, cost: 0, error: state === 'failed' ? 'network' : null, order: 0 }
  queue.jobs.setState(state ? { [job.id]: job } : {}, true)
}
