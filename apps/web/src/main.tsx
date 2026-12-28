import './strict.ts'
import '@fontsource-variable/google-sans-flex'
import '@fontsource-variable/literata'
import '@fontsource-variable/noto-sans-jp'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource/shippori-mincho/500.css'
import '@fontsource/shippori-mincho/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App, startAt } from './app/App.tsx'
import { Problem } from './app/Problem.tsx'
import { Providers } from './app/Providers.tsx'
import { restoreAfterUpdate } from './app/UpdateGate.tsx'
import { logHere, useAccount, watchAccount } from './data/account.ts'
import { cleanup, getData, SPACE, useSettings } from './data/index.ts'
import { accountHere, serverHere, spaces, usedServers } from './data/space.ts'
import { startData } from './data/start.ts'
import { installNativeSessionStore, installSessionStore } from './data/sync/session.ts'
import { report } from './diagnostics.ts'
import { cleanRecordings, openEar, registerAlign } from './engine/align/index.ts'
import { registerCloud, startCloudWork } from './engine/cloud/index.ts'
import { startExplainWork } from './engine/explain/index.ts'
import { recoverNativeBackground, startNativeBackgroundCoordinator } from './engine/native/index.ts'
import { queue } from './engine/queue/index.ts'
import { watchServices } from './engine/queue/recover.ts'
import { startSpeechWork } from './engine/speech/index.ts'
import { loadWordTable, openDesk, registerImport, resumeImports } from './engine/text/index.ts'
import { background, handleFailure } from './errors.ts'
import { openJobs } from './features/jobs/index.ts'
import { syncPendingNativeProgress } from './features/player/player.ts'
import { startI18n } from './i18n/index.ts'
import { desktopSessionStore } from './platform/desktop/sessionStore.ts'
import { bindAndroidBackButton, bindTaskNotifications, createNativeSessionBridge, deviceKind, enterDesktop, hasNativeVault, isDesktop, startOfflineReady, startPwaEarly } from './platform/index.ts'
import { sessionStore } from './platform/web/sessionStore.ts'

// 尽早捕获 beforeinstallprompt 与 appinstalled，避免在首屏初始化完成前错过事件。
startPwaEarly()
bindAndroidBackButton()

const root = createRoot(document.getElementById('root') as HTMLElement)
window.addEventListener('error', (e) => {
  if (e.error) handleFailure(e.error, { area: 'app', code: 'app.error', level: 'critical' })
})
window.addEventListener('unhandledrejection', (e) => handleFailure(e.reason, { area: 'app', code: 'app.rejection', level: 'critical' }))
/** 桌面版的主进程只替现在这个空间、这个账号做事，换了人要马上告诉它 */
const enterHere = () => enterDesktop({ space: SPACE, server: serverHere(), account: accountHere()?.id ?? '', servers: [...usedServers(spaces())] })
async function start() {
  if (isDesktop()) {
    await enterHere()
    useAccount.subscribe((now, old) => {
      if (now.here?.id !== old.here?.id || now.server !== old.server) void background(enterHere, { area: 'account', code: 'app.capability', level: 'error' })
    })
  }
  await startI18n(useSettings.getState().uiLanguage)
  await startData(deviceKind())
  logHere()
  installSessionStore(isDesktop() ? desktopSessionStore : sessionStore)
  if (hasNativeVault() || isDesktop()) installNativeSessionStore(createNativeSessionBridge(SPACE))
  watchAccount(deviceKind())
  const syncNativeProgress = () => {
    void background(() => syncPendingNativeProgress(), { area: 'player', code: 'app.capability', level: 'warning', recovering: true })
  }
  syncNativeProgress()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNativeProgress()
  })
  startNativeBackgroundCoordinator()
  void background(() => cleanup.resume(), { area: 'storage', code: 'storage.cleanup', level: 'error' })
  registerImport(openDesk)
  registerAlign(openEar)
  registerCloud()
  startSpeechWork()
  startExplainWork()
  watchServices()
  // 先完成本空间原生后台结果回收与幂等落库，再启动前端任务队列，避免与 queue.start 竞争或重复请求
  await background(() => recoverNativeBackground(), { area: 'jobs', code: 'app.capability', level: 'warning', recovering: true })
  await queue.start()
  await restoreAfterUpdate(startAt)
  void background(() => bindTaskNotifications(openJobs), { area: 'jobs', code: 'app.capability', level: 'warning', recovering: true })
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
