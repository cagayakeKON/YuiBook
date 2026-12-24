import { createRoot } from 'react-dom/client'
import { Alerts } from '../app/Alerts.tsx'
import { Problem } from '../app/Problem.tsx'
import { Providers } from '../app/Providers.tsx'
import { createContentStore } from '../data/content/index.ts'
import { cleanup, explainTable, ledger, soundTable } from '../data/index.ts'
import { useCloud } from '../data/sync/index.ts'
import { diagnostics, report } from '../diagnostics.ts'
import { connect } from '../engine/worker.ts'
import { CloudSettings } from '../features/settings/CloudSettings.tsx'
import { StoredCard, StoredContent } from '../features/settings/StoredContent.tsx'
import { UsageSettings } from '../features/settings/UsageSettings.tsx'
import { useUsage } from '../features/settings/useUsage.ts'
import { startI18n } from '../i18n/index.ts'
import { ids } from '../testids.ts'
import { Toaster } from '../ui/Toast.tsx'

export async function workerFailure() {
  const url = URL.createObjectURL(new Blob(['onmessage = () => { throw Error("unexpected") }'], { type: 'text/javascript' }))
  const worker = new Worker(url)
  worker.addEventListener('error', (event) => event.preventDefault())
  const tools = connect<{ run(): Promise<void> }>(worker, ['run'])
  const ask = () => tools.run().catch((error: Error) => error.message)
  try {
    const pending = await Promise.all([ask(), ask()])
    return [...pending, await ask()]
  } finally {
    tools.close()
    URL.revokeObjectURL(url)
  }
}

export async function roundTrip() {
  const store = createContentStore('browser-test')
  const path = 'books/a/audio/1.mp3'
  await store.putFile(path, new Blob([new Uint8Array([0, 29, 255])], { type: 'audio/mpeg' }))
  const data = await store.file(path)
  const url = await store.audioUrl({ id: 'a', sample: false }, 'audio/1.mp3')
  if (!data || !url) throw new Error('content.missing')
  try {
    const response = await fetch(url)
    await store.remove([path])
    return { type: data.type, bytes: [...new Uint8Array(await data.arrayBuffer())], readBack: [...new Uint8Array(await response.arrayBuffer())], removed: !(await store.has(path)) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function mountAlert() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  createRoot(root).render(
    <Providers>
      <Alerts />
    </Providers>,
  )
  let attempts = 0
  report({
    area: 'storage',
    code: 'storage.write',
    level: 'critical',
    retry: async () => {
      await Promise.resolve()
      if (++attempts === 1) throw new Error('retry')
    },
  })
}

async function stored(target: 'summary' | 'list' | 'remove') {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  const row = { bookId: null, count: 1, bytes: 128, cost: 0.1 }
  let first = true
  const failOnce = async () => {
    if (!first) return [row]
    first = false
    throw new Error('private path')
  }
  explainTable.sizes = target === 'summary' ? failOnce : async () => [row]
  soundTable.sizes = target === 'list' ? failOnce : async () => []
  cleanup.clear = async () => {
    throw new Error('private path')
  }
  createRoot(root).render(
    <Providers>
      {target === 'summary' ? <StoredCard /> : <StoredContent />}
      <Toaster testId={ids.app.toast} />
    </Providers>,
  )
}
export const storedSummary = () => stored('summary')
export const storedList = () => stored('list')
export const storedRemove = () => stored('remove')
export const log = () => diagnostics.export()

function Usage() {
  const usage = useUsage()
  return <UsageSettings usage={usage} />
}

export async function mountUsage() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  let available = false
  ledger.watch = (_day, show, failed) => {
    queueMicrotask(() => (available ? show([]) : failed?.()))
    return () => {
      available = true
    }
  }
  createRoot(root).render(
    <Providers>
      <Usage />
    </Providers>,
  )
}

export async function mountUsageNotice() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  createRoot(root).render(
    <Providers>
      <Alerts />
      <Toaster testId={ids.app.toast} />
    </Providers>,
  )
  const warning = { area: 'usage', code: 'storage.usage', level: 'warning' } as const
  report({ ...warning, visible: true })
  report({ ...warning, recovering: true })
  report({
    ...warning,
    retry: async () => {
      report({ area: 'usage', level: 'info', code: 'storage.saved' })
    },
  })
}

export async function mountSpaceIssue() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  createRoot(root).render(
    <Providers>
      <Problem start space />
    </Providers>,
  )
}
export async function mountCloud() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  createRoot(root).render(
    <Providers>
      <CloudSettings />
    </Providers>,
  )
}
export function refreshCloud() {
  useCloud.setState({ books: new Map() })
}
