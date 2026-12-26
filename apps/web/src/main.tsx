import './strict.ts'
import '@fontsource-variable/google-sans-flex'
import '@fontsource-variable/literata'
import '@fontsource-variable/noto-sans-jp'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource/shippori-mincho/500.css'
import '@fontsource/shippori-mincho/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import { Problem } from './app/Problem.tsx'
import { Providers } from './app/Providers.tsx'
import { logHere, watchAccount } from './data/account.ts'
import { cleanup, getData, useSettings } from './data/index.ts'
import { startData } from './data/start.ts'
import { installSessionStore } from './data/sync/session.ts'
import { report } from './diagnostics.ts'
import { cleanRecordings, openEar, registerAlign } from './engine/align/index.ts'
import { registerCloud, startCloudWork } from './engine/cloud/index.ts'
import { startExplainWork } from './engine/explain/index.ts'
import { queue } from './engine/queue/index.ts'
import { watchServices } from './engine/queue/recover.ts'
import { startSpeechWork } from './engine/speech/index.ts'
import { loadWordTable, openDesk, registerImport, resumeImports } from './engine/text/index.ts'
import { background, handleFailure } from './errors.ts'
import { startI18n } from './i18n/index.ts'
import { deviceKind, startOfflineReady, startPwaEarly } from './platform/index.ts'
import { sessionStore } from './platform/web/sessionStore.ts'

// 尽早捕获 beforeinstallprompt 与 appinstalled，避免在首屏初始化完成前错过事件。
startPwaEarly()

const root = createRoot(document.getElementById('root') as HTMLElement)
window.addEventListener('error', (e) => {
  if (e.error) handleFailure(e.error, { area: 'app', code: 'app.error', level: 'critical' })
})
window.addEventListener('unhandledrejection', (e) => handleFailure(e.reason, { area: 'app', code: 'app.rejection', level: 'critical' }))
async function start() {
  await startI18n(useSettings.getState().uiLanguage)
  await startData(deviceKind())
  logHere()
  installSessionStore(sessionStore)
  watchAccount(deviceKind())
  void background(() => cleanup.resume(), { area: 'storage', code: 'storage.cleanup', level: 'error' })
  registerImport(openDesk)
  registerAlign(openEar)
  registerCloud()
  startSpeechWork()
  startExplainWork()
  watchServices()
  await queue.start()
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  report({ area: 'app', code: 'app.ready', level: 'info' })
  void startOfflineReady()
  resumeImports()
  // 书架上用得到的词表延迟到空闲时预取：避免刚启动就点封面时抢占主线程；断网前照常缓存重音和音标
  const preloadTables = () => {
    for (const lang of new Set(getData().library.books.map((b) => b.lang.code))) void loadWordTable(lang)
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(preloadTables, { timeout: 1500 })
  else setTimeout(preloadTables, 500)
  startCloudWork()
  void background(() => cleanRecordings(), { area: 'storage', level: 'warning', code: 'storage.cleanup', recovering: true })
}
void start().catch(async (error: unknown) => {
  const space = error instanceof Error && error.message.startsWith('space.')
  const jobs = error instanceof Error && error.message === 'storage.queue'
  handleFailure(error, { area: 'app', code: space ? 'storage.space' : jobs ? 'storage.queue' : 'app.start', level: 'critical', visible: true })
  await background(() => startI18n(useSettings.getState().uiLanguage), { area: 'app', level: 'warning', code: 'app.locale', recovering: true })
  root.render(
    <Providers>
      <Problem start space={space} jobs={jobs} />
    </Providers>,
  )
})
