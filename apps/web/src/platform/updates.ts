import { createStore } from 'zustand/vanilla'
import { isAndroidNative } from './android/bridge.ts'
import { isDesktop } from './desktop/bridge.ts'
import { desktopUpdater } from './desktop/updates.ts'
import { pwa } from './web/pwa.ts'
import type { SwStatusReply, WebRelease } from './web/swCore.ts'

export type UpdateStage = 'idle' | 'checking' | 'current' | 'preparing' | 'wifi' | 'downloading' | 'verifying' | 'ready' | 'permission' | 'saving' | 'installing' | 'success' | 'cancelled' | 'blocked' | 'offline' | 'failed' | 'invalid' | 'storage' | 'limited' | 'unsupported'
export interface UpdateState {
  stage: UpdateStage
  current: string
  latest?: string
  target?: string
  notes?: Record<string, string>
  bytes?: number
  total?: number
}
interface Updater {
  status(): Promise<UpdateState>
  check(options: { manual: boolean }): Promise<UpdateState>
  allowData(options: { target: string }): Promise<UpdateState>
  prepare(options: { target: string }): Promise<UpdateState>
  install(options: { target: string }): Promise<UpdateState>
  release(): Promise<void>
}
const native = (): Updater | null | undefined => (isAndroidNative() ? (window as unknown as { Capacitor: { Plugins: { YuiBookUpdate?: Updater } } }).Capacitor.Plugins.YuiBookUpdate : desktopUpdater())
/** 装在设备上的应用。更新要换掉整个应用，不看 Service Worker */
const installed = () => isAndroidNative() || isDesktop()
export const updates = createStore<UpdateState>(() => ({ stage: 'idle', current: '' }))
const set = (state: UpdateState) => updates.setState(state, true)
const stage = (stage: UpdateStage) => updates.setState({ stage })
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let paused = false
let action = false
let checking: Promise<void> | undefined
let hold: (version: string) => Promise<void>
let release: () => void
let request: { version: string; token: string; committed: boolean; reloaded: boolean; timer: ReturnType<typeof setTimeout> } | undefined
function thaw() {
  if (request) clearTimeout(request.timer)
  request = undefined
  if (paused) {
    paused = false
    release()
  }
}
function ask<T>(worker: ServiceWorker, type: string, extra = {}, timeout = 12000) {
  return new Promise<T>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    const timer = setTimeout(() => {
      port1.close()
      reject(new Error('update.timeout'))
    }, timeout)
    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      port1.close()
      resolve(data)
    }
    worker.postMessage({ type, ...extra }, [port2])
  })
}
async function webCheck(manual: boolean) {
  if (!navigator.serviceWorker || ['disabled', 'unsupported'].includes(pwa.getSnapshot().offlineStatus)) {
    set({ stage: 'unsupported', current: '' })
    return
  }
  await pwa.startOffline()
  const reg = await navigator.serviceWorker.getRegistration('/')
  const worker = navigator.serviceWorker.controller
  if (!worker || !reg) throw new Error('update.unavailable')
  const info = await ask<SwStatusReply>(worker, 'yuibook-sw-status')
  const current = info.display || info.version
  updates.setState({ current })
  if (!navigator.onLine) {
    stage('offline')
    return
  }
  await pwa.checkUpdate?.(manual)
  const end = Date.now() + 30000
  while (reg.installing && Date.now() < end) await delay(120)
  // 等待浏览器检查或安装新缓存时，设备可能已离线。
  if (!navigator.onLine) {
    stage('offline')
    return
  }
  const response = await fetch('/yuibook-update.json', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error('update.unconfirmed')
  const meta: WebRelease = await response.json()
  if (!meta.webBuildId || !meta.webVersion) throw new Error('update.unconfirmed')
  if (meta.webBuildId === info.version) {
    set({ stage: info.ok ? 'current' : 'failed', current, latest: current })
    return
  }
  const candidate = reg.waiting && (await ask<WebRelease | null>(reg.waiting, 'yuibook-release', {}, 25000))
  if (!candidate || candidate.webBuildId !== meta.webBuildId) throw new Error('update.unavailable')
  set({ stage: 'ready', current, latest: candidate.webVersion, target: candidate.webBuildId, notes: candidate.notes })
}
export function checkUpdates(manual = true) {
  if (checking) return checking
  if (action || paused) return Promise.resolve()
  const bridge = native()
  if (manual) stage('checking')
  checking = (async () => {
    if (bridge) {
      if (!updates.getState().current) set(await bridge.status())
      set(await bridge.check({ manual }))
    } else if (installed()) stage('unsupported')
    else await webCheck(manual)
  })()
    .catch(() => stage(navigator.onLine ? 'failed' : 'offline'))
    .finally(() => {
      checking = undefined
    })
  return checking
}
async function reloadIfReady() {
  const current = request
  const worker = navigator.serviceWorker.controller
  if (!current?.committed || current.reloaded || !worker) return
  const reply = await ask<SwStatusReply>(worker, 'yuibook-sw-status').catch(() => null)
  if (request !== current || current.reloaded || !reply?.ok || reply.version !== current.version) return
  current.reloaded = true
  clearTimeout(current.timer)
  window.location.reload()
}
function abortSwitch() {
  thaw()
  stage('blocked')
}
async function message(event: MessageEvent) {
  const { type, token, version } = event.data ?? {}
  if (!['yuibook-save', 'yuibook-cancel', 'yuibook-commit'].includes(type)) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  if (!reg || !event.source || (event.source !== reg.waiting && event.source !== reg.active)) return
  if (type === 'yuibook-save') {
    const port = event.ports[0]
    if (!port) return
    if (request || !token || !version || event.source !== reg.waiting) {
      port.postMessage({ ok: false, token })
      return
    }
    request = { version, token, committed: false, reloaded: false, timer: setTimeout(abortSwitch, 80000) }
    paused = true
    stage('saving')
    try {
      await hold(version)
      port.postMessage({ token, ok: request?.token === token })
    } catch {
      port.postMessage({ token, ok: false })
      abortSwitch()
    }
  } else if (request && request.token === token && request.version === version) {
    if (type === 'yuibook-cancel') abortSwitch()
    else {
      request.committed = true
      void reloadIfReady()
    }
  }
}
async function refreshNative(bridge: Updater) {
  const state = await bridge.status()
  if (action || checking) return
  if (paused && state.stage !== 'installing') {
    await bridge.release()
    thaw()
  }
  set(state)
}
export async function updateNow(data = false) {
  const { target } = updates.getState()
  if (!target || action || paused || checking) return
  action = true
  const bridge = native()
  try {
    if (bridge) {
      if (data) {
        set(await bridge.allowData({ target }))
        return
      }
      stage('verifying')
      const state = await bridge.prepare({ target })
      if (state.stage !== 'ready') {
        set(state)
        return
      }
      paused = true
      stage('saving')
      await hold(target)
      const outcome = await bridge.install({ target })
      if (outcome.stage !== 'installing') {
        await bridge.release()
        thaw()
      }
      set(outcome)
    } else {
      const reg = await navigator.serviceWorker.getRegistration('/')
      if (!reg?.waiting || !(await ask<boolean>(reg.waiting, 'yuibook-switch', { version: target, token: crypto.randomUUID() }, 75000))) abortSwitch()
    }
  } catch {
    if (bridge) await bridge.release().catch(() => undefined)
    abortSwitch()
  } finally {
    action = false
  }
}
export function observeUpdates(save: (target: string) => Promise<void>, resume: () => void) {
  hold = save
  release = resume
  const bridge = native()
  const sw = !installed() && navigator.serviceWorker
  let last = 0
  const check = () => {
    if (document.visibilityState !== 'visible') return
    if (request?.committed) {
      void reloadIfReady()
      return
    }
    if (bridge && paused) {
      void refreshNative(bridge).catch(() => stage('failed'))
      return
    }
    if (!bridge && updates.getState().stage !== 'offline' && Date.now() - last < 30000) return
    last = Date.now()
    void checkUpdates(false)
  }
  const off = pwa.subscribe(() => {
    if (pwa.getSnapshot().updateReady)
      void (checking ?? Promise.resolve()).then(() => {
        if (!paused && updates.getState().stage !== 'ready') void checkUpdates(false)
      })
  })
  const timer =
    bridge &&
    setInterval(() => {
      if (!action && !checking && document.visibilityState === 'visible' && ['installing', 'downloading', 'verifying', 'wifi'].includes(updates.getState().stage)) void refreshNative(bridge).catch(() => stage('failed'))
    }, 1200)
  if (sw) {
    sw.addEventListener('message', message)
    sw.addEventListener('controllerchange', reloadIfReady)
  }
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange', check)
  check()
  return () => {
    off()
    if (timer) clearInterval(timer)
    if (sw) {
      sw.removeEventListener('message', message)
      sw.removeEventListener('controllerchange', reloadIfReady)
    }
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  }
}
