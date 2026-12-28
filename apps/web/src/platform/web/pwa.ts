import { handleFailure } from '../../errors.ts'
import type { InstallGuideKind, OfflineStatus, PwaSnapshot } from '../types.ts'
import { deviceKind } from './device.ts'
import { keepStorage } from './files.ts'
import type { SwStatusReply } from './swCore.ts'

declare const __YUIBOOK_SW__: boolean | undefined

export const DISMISS_IMPORT_GUIDE_KEY = 'yuibook.pwa.dismissedImportGuide'
export const DISMISS_STANDALONE_HINT_KEY = 'yuibook.pwa.dismissedStandaloneHint'
const INSTALL_HINT_KEY = 'yuibook.pwa.installHintSeen'

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>
}

export interface BrowserEnvInput {
  userAgent: string
  maxTouchPoints: number
  standaloneMedia: boolean
  navigatorStandalone: boolean
  isSecureContext: boolean
  protocol: string
  hostname: string
  nativeShell?: boolean
}

export interface BrowserEnv {
  nativeShell: boolean
  standalone: boolean
  secureContext: boolean
  guide: InstallGuideKind
}

const EMBEDDED_UA = /MicroMessenger|QQ\/|Weibo|Line\/|Instagram|FBAN|FBAV|BytedanceWebview|musical_ly|TikTok|xhs|;\s*wv\b/i
const IOS_THIRD_PARTY = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/

export function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

export function detectInstallEnvironment(input: BrowserEnvInput): BrowserEnv {
  const { userAgent, maxTouchPoints, standaloneMedia, navigatorStandalone, isSecureContext, protocol, hostname } = input
  const nativeShell = Boolean(input.nativeShell || (protocol !== 'https:' && protocol !== 'http:'))
  const standalone = !nativeShell && (standaloneMedia || navigatorStandalone)
  const secureContext = isSecureContext || isLocalHostname(hostname)
  const device = deviceKind({ userAgent, maxTouchPoints })

  const guide = ((): InstallGuideKind => {
    if (EMBEDDED_UA.test(userAgent)) return 'embedded'
    if (device === 'iphone' || device === 'ipad') {
      if (IOS_THIRD_PARTY.test(userAgent)) return 'ios-other'
      return /Safari\//.test(userAgent) ? 'ios-safari' : 'embedded'
    }
    if (device === 'android') {
      if (/Firefox\/|Fenix\//.test(userAgent)) return 'shortcut-only'
      if (/Chrome\/|Chromium\/|EdgA\/|SamsungBrowser\//.test(userAgent)) return 'android-chrome'
      return 'shortcut-only'
    }
    if (/Edg\//.test(userAgent)) return 'desktop-edge'
    if (/Firefox\//.test(userAgent)) return 'shortcut-only'
    if (/Chrome\/|Chromium\//.test(userAgent)) return 'desktop-chrome'
    if (device === 'mac' && /Safari\//.test(userAgent)) return 'mac-safari'
    return 'shortcut-only'
  })()

  return { nativeShell, standalone, secureContext, guide }
}

/** 独立应用或已确认安装后隐藏安装邀请；Safari 普通标签页绝不推断另一入口是否已安装 */
export const canShowInstallInvite = (snapshot: Pick<PwaSnapshot, 'nativeShell' | 'standalone' | 'installed'>): boolean => !snapshot.nativeShell && !snapshot.standalone && !snapshot.installed

export interface ServiceWorkerLike {
  readonly state: ServiceWorkerState
  postMessage(message: unknown, transfer?: Transferable[]): void
  addEventListener(type: 'statechange', listener: () => void): void
  removeEventListener(type: 'statechange', listener: () => void): void
}

export interface ServiceWorkerRegistrationLike {
  readonly installing: ServiceWorkerLike | null
  readonly waiting: ServiceWorkerLike | null
  readonly active: ServiceWorkerLike | null
  update(): Promise<void>
  addEventListener(type: 'updatefound', listener: () => void): void
  removeEventListener(type: 'updatefound', listener: () => void): void
}

export interface ServiceWorkerContainerLike {
  readonly controller: ServiceWorkerLike | null
  register(scriptURL: string, options?: RegistrationOptions): Promise<ServiceWorkerRegistrationLike>
  addEventListener(type: 'controllerchange', listener: () => void): void
  removeEventListener(type: 'controllerchange', listener: () => void): void
}

export interface MediaQueryLike {
  readonly matches: boolean
  addEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void
  removeEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void
}

export interface PwaDeps {
  env: BrowserEnv
  swEnabled: boolean
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null
  doc: { readonly visibilityState: DocumentVisibilityState; addEventListener(type: 'visibilitychange', listener: () => void): void; removeEventListener(type: 'visibilitychange', listener: () => void): void } | null
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
  serviceWorker: ServiceWorkerContainerLike | null
  standaloneQuery: MediaQueryLike | null
  probe?: (worker: ServiceWorkerLike, type: 'yuibook-sw-status' | 'yuibook-sw-repair') => Promise<SwStatusReply | null>
  persistStorage?: () => void
  onWarning?: (error: unknown) => void
  now?: () => number
}

const PROBE_TIMEOUT_MS = 5000
const UPDATE_THROTTLE_MS = 30_000

function defaultProbe(worker: ServiceWorkerLike, type: 'yuibook-sw-status' | 'yuibook-sw-repair'): Promise<SwStatusReply | null> {
  if (typeof MessageChannel === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => {
      channel.port1.onmessage = null
      resolve(null)
    }, PROBE_TIMEOUT_MS)
    channel.port1.onmessage = ({ data }: MessageEvent<SwStatusReply>) => {
      clearTimeout(timer)
      channel.port1.onmessage = null
      resolve(data && typeof data === 'object' && typeof data.ok === 'boolean' ? data : null)
    }
    try {
      worker.postMessage({ type }, [channel.port2])
    } catch {
      clearTimeout(timer)
      resolve(null)
    }
  })
}

function readFlag(storage: Pick<Storage, 'getItem'> | null, key: string): boolean {
  try {
    return storage?.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(storage: Pick<Storage, 'setItem'> | null, key: string): void {
  try {
    storage?.setItem(key, '1')
  } catch {
    // 隐私模式或存储受限时保留当前会话内的关闭状态。
  }
}

export interface PwaController {
  checkUpdate?(manual: boolean): Promise<void>
  getSnapshot(): PwaSnapshot
  subscribe(listener: () => void): () => void
  startEarly(): void
  startOffline(options?: { repair?: boolean }): Promise<void>
  retryOffline(): Promise<void>
  triggerInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'>
  takeInstallHint(): boolean
  dismissImportGuide(): void
  dismissStandaloneHint(): void
  dispose(): void
}

export function createPwaController(deps: PwaDeps): PwaController {
  const probe = deps.probe ?? defaultProbe
  const now = deps.now ?? Date.now
  const initialOffline: OfflineStatus = deps.env.nativeShell || !deps.swEnabled ? 'disabled' : !deps.env.secureContext || !deps.serviceWorker ? 'unsupported' : 'preparing'

  let snapshot: PwaSnapshot = {
    nativeShell: deps.env.nativeShell,
    standalone: deps.env.standalone,
    installed: false,
    canPrompt: false,
    prompting: false,
    promptOutcome: null,
    guide: deps.env.guide,
    secureContext: deps.env.secureContext,
    offlineStatus: initialOffline,
    updateReady: false,
    dismissedImportGuide: readFlag(deps.storage, DISMISS_IMPORT_GUIDE_KEY),
    dismissedStandaloneHint: readFlag(deps.storage, DISMISS_STANDALONE_HINT_KEY),
  }

  let deferredPrompt: BeforeInstallPromptEvent | null = null
  let registration: ServiceWorkerRegistrationLike | null = null
  let preparing: Promise<void> | null = null
  let earlyStarted = false
  let swListenersAttached = false
  let lastUpdateCheck = 0
  const listeners = new Set<() => void>()
  const cleanups: (() => void)[] = []

  const set = (patch: Partial<PwaSnapshot>) => {
    let changed = false
    for (const [key, value] of Object.entries(patch) as [keyof PwaSnapshot, PwaSnapshot[keyof PwaSnapshot]][]) {
      if (!Object.is(snapshot[key], value)) {
        changed = true
        break
      }
    }
    if (!changed) return
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) listener()
  }

  const onBeforeInstallPrompt = (raw: Event) => {
    const event = raw as BeforeInstallPromptEvent
    event.preventDefault()
    if (snapshot.nativeShell || snapshot.standalone || snapshot.installed) return
    deferredPrompt = event
    set({ canPrompt: true, promptOutcome: null })
  }

  const onAppInstalled = () => {
    writeFlag(deps.storage, INSTALL_HINT_KEY)
    deferredPrompt = null
    set({ installed: true, canPrompt: false, prompting: false, promptOutcome: 'accepted' })
  }

  const onStandaloneChange = (event: { matches: boolean }) => {
    if (snapshot.nativeShell) return
    const standalone = event.matches
    if (standalone) {
      deferredPrompt = null
      writeFlag(deps.storage, INSTALL_HINT_KEY)
    }
    set({ standalone, ...(standalone ? { canPrompt: false } : {}) })
  }

  const onStorage = () => {
    set({
      dismissedImportGuide: snapshot.dismissedImportGuide || readFlag(deps.storage, DISMISS_IMPORT_GUIDE_KEY),
      dismissedStandaloneHint: snapshot.dismissedStandaloneHint || readFlag(deps.storage, DISMISS_STANDALONE_HINT_KEY),
    })
  }

  const startEarly = () => {
    if (earlyStarted) return
    earlyStarted = true
    if (snapshot.standalone) writeFlag(deps.storage, INSTALL_HINT_KEY)
    if (deps.target) {
      deps.target.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      deps.target.addEventListener('appinstalled', onAppInstalled)
      deps.target.addEventListener('storage', onStorage)
      cleanups.push(() => {
        deps.target?.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
        deps.target?.removeEventListener('appinstalled', onAppInstalled)
        deps.target?.removeEventListener('storage', onStorage)
      })
    }
    if (deps.standaloneQuery) {
      deps.standaloneQuery.addEventListener('change', onStandaloneChange)
      cleanups.push(() => deps.standaloneQuery?.removeEventListener('change', onStandaloneChange))
    }
  }

  const triggerInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const event = deferredPrompt
    if (!event || snapshot.prompting || snapshot.standalone || snapshot.installed || snapshot.nativeShell) return 'unavailable'
    writeFlag(deps.storage, INSTALL_HINT_KEY)
    // 每个 beforeinstallprompt 事件只能消费一次，在弹窗前先清空引用。
    deferredPrompt = null
    set({ canPrompt: false, prompting: true })
    try {
      await event.prompt()
      const choice = await event.userChoice
      const outcome: 'accepted' | 'dismissed' = choice?.outcome === 'accepted' ? 'accepted' : 'dismissed'
      set({ prompting: false, promptOutcome: outcome })
      return outcome
    } catch {
      set({ prompting: false })
      return 'unavailable'
    }
  }

  const verifyWorker = async (worker: ServiceWorkerLike | null, mode: 'yuibook-sw-status' | 'yuibook-sw-repair'): Promise<boolean> => {
    const sw = deps.serviceWorker
    if (!sw || !worker) return false
    const reply = await probe(worker, mode)
    const controlled = Boolean(sw.controller)
    if (reply?.ok && controlled) {
      set({ offlineStatus: 'ready' })
      deps.persistStorage?.()
      return true
    }
    // 已有可用旧版本时不误报为离线失败，只有当前确实不可离线接管时才标为失败。
    if (!controlled || !reply?.ok) set({ offlineStatus: 'failed' })
    return false
  }

  const watchInstalling = (worker: ServiceWorkerLike, hadController: boolean): Promise<void> =>
    new Promise((resolve) => {
      const done = () => {
        worker.removeEventListener('statechange', onState)
        resolve()
      }
      const onState = () => {
        if (worker.state === 'installed') {
          if (hadController && deps.serviceWorker?.controller) {
            set({ updateReady: true })
            done()
          }
          return
        }
        if (worker.state === 'activated') {
          void verifyWorker(worker, 'yuibook-sw-status').finally(done)
          return
        }
        if (worker.state === 'redundant') {
          if (hadController && deps.serviceWorker?.controller) {
            // 新版本准备失败时保留原有可用版本，不打断当前阅读。
            set({ updateReady: false })
          } else {
            if (!registration?.active && !registration?.waiting) registration = null
            set({ offlineStatus: 'failed' })
            deps.onWarning?.(new Error('pwa.offline'))
          }
          done()
        }
      }
      worker.addEventListener('statechange', onState)
      cleanups.push(() => worker.removeEventListener('statechange', onState))
    })

  let updating: Promise<void> | undefined
  const checkForUpdate = async (manual = false) => {
    if (updating) return updating
    if (!registration) return
    const t = now()
    if (!manual && t - lastUpdateCheck < UPDATE_THROTTLE_MS) return
    lastUpdateCheck = t
    updating = registration.update().finally(() => {
      updating = undefined
    })
    return updating
  }

  const attachRegistration = (reg: ServiceWorkerRegistrationLike) => {
    const sw = deps.serviceWorker
    if (!sw) return
    const onUpdateFound = () => {
      const incoming = reg.installing
      if (!incoming) return
      void watchInstalling(incoming, Boolean(sw.controller))
    }
    reg.addEventListener('updatefound', onUpdateFound)
    cleanups.push(() => reg.removeEventListener('updatefound', onUpdateFound))

    if (!swListenersAttached) {
      swListenersAttached = true
      const onControllerChange = () => {
        // 不强制刷新正在阅读的窗口；只重新核对当前控制器的离线缓存状态。
        const current = reg.active ?? sw.controller
        if (current) void verifyWorker(current, 'yuibook-sw-status')
      }
      sw.addEventListener('controllerchange', onControllerChange)
      cleanups.push(() => sw.removeEventListener('controllerchange', onControllerChange))

      if (deps.target) {
        const onOnline = () => void checkForUpdate().catch(() => undefined)
        deps.target.addEventListener('online', onOnline)
        cleanups.push(() => deps.target?.removeEventListener('online', onOnline))
      }
      if (deps.doc) {
        const onVisible = () => {
          if (deps.doc?.visibilityState === 'visible') void checkForUpdate().catch(() => undefined)
        }
        deps.doc.addEventListener('visibilitychange', onVisible)
        cleanups.push(() => deps.doc?.removeEventListener('visibilitychange', onVisible))
      }
    }
  }

  const startOffline = async (options?: { repair?: boolean }): Promise<void> => {
    if (snapshot.nativeShell || !deps.swEnabled) {
      set({ offlineStatus: 'disabled' })
      return
    }
    if (!snapshot.secureContext || !deps.serviceWorker) {
      set({ offlineStatus: 'unsupported' })
      return
    }
    if (preparing) return preparing

    const run = (async () => {
      const sw = deps.serviceWorker
      if (!sw) return
      if (snapshot.offlineStatus !== 'ready') set({ offlineStatus: 'preparing' })
      try {
        const usable = registration && (registration.active || registration.waiting || registration.installing) ? registration : null
        const reg = usable ?? (await sw.register('/sw.js', { scope: '/', updateViaCache: 'none' }))
        const isFirstAttach = registration !== reg
        registration = reg
        if (isFirstAttach) attachRegistration(reg)

        if (reg.waiting && sw.controller) set({ updateReady: true })

        if (options?.repair) {
          lastUpdateCheck = now()
          await reg.update().catch(() => undefined)
          if (reg.waiting && sw.controller) set({ updateReady: true })
        }

        if (reg.active) {
          await verifyWorker(reg.active, options?.repair ? 'yuibook-sw-repair' : 'yuibook-sw-status')
          return
        }
        if (reg.installing) {
          await watchInstalling(reg.installing, Boolean(sw.controller))
          return
        }
        if (reg.waiting && !sw.controller) {
          set({ offlineStatus: 'failed' })
          return
        }
        set({ offlineStatus: 'failed' })
      } catch (error) {
        if (!sw.controller) {
          set({ offlineStatus: 'failed' })
          deps.onWarning?.(error)
        }
      }
    })().finally(() => {
      preparing = null
    })

    preparing = run
    return run
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    checkUpdate: checkForUpdate,
    startEarly,
    startOffline,
    retryOffline: () => startOffline({ repair: true }),
    triggerInstall,
    takeInstallHint() {
      if (!canShowInstallInvite(snapshot) || !snapshot.secureContext || snapshot.prompting || snapshot.promptOutcome || snapshot.dismissedImportGuide) return false
      // Chromium 只在浏览器给出安装事件时邀请。Safari 需要按步骤手动添加。
      const manual = snapshot.guide === 'ios-safari' || snapshot.guide === 'ios-other' || snapshot.guide === 'mac-safari'
      if (!manual && !snapshot.canPrompt) return false
      if (readFlag(deps.storage, INSTALL_HINT_KEY)) return false
      writeFlag(deps.storage, INSTALL_HINT_KEY)
      // 无法持久化时不主动显示，避免每次启动都打扰。
      return readFlag(deps.storage, INSTALL_HINT_KEY)
    },
    dismissImportGuide() {
      writeFlag(deps.storage, DISMISS_IMPORT_GUIDE_KEY)
      set({ dismissedImportGuide: true })
    },
    dismissStandaloneHint() {
      writeFlag(deps.storage, DISMISS_STANDALONE_HINT_KEY)
      set({ dismissedStandaloneHint: true })
    },
    dispose() {
      for (const stop of cleanups.splice(0)) stop()
      listeners.clear()
      deferredPrompt = null
      registration = null
    },
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function browserDeps(): PwaDeps {
  const hasWindow = typeof window !== 'undefined'
  const nav = typeof navigator !== 'undefined' ? navigator : undefined
  const standaloneQuery = hasWindow && typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null
  const navigatorStandalone = Boolean((nav as (Navigator & { standalone?: boolean }) | undefined)?.standalone)
  const nativeShell = hasWindow && ('Capacitor' in window || 'yuibookDesktop' in window)
  const loc = hasWindow ? window.location : { protocol: 'https:', hostname: 'localhost' }
  const env = detectInstallEnvironment({
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    standaloneMedia: Boolean(standaloneQuery?.matches),
    navigatorStandalone,
    isSecureContext: hasWindow ? Boolean(window.isSecureContext) : true,
    protocol: loc.protocol,
    hostname: loc.hostname,
    nativeShell,
  })
  const swEnabled = typeof __YUIBOOK_SW__ !== 'undefined' && __YUIBOOK_SW__
  return {
    env,
    swEnabled,
    target: hasWindow ? window : null,
    doc: typeof document !== 'undefined' ? document : null,
    storage: safeStorage(),
    serviceWorker: nav && 'serviceWorker' in nav ? (nav.serviceWorker as unknown as ServiceWorkerContainerLike) : null,
    standaloneQuery: standaloneQuery as unknown as MediaQueryLike | null,
    persistStorage: keepStorage,
    onWarning: (error) => handleFailure(error, { area: 'app', code: 'pwa.offline', level: 'warning', visible: true }),
  }
}

export const pwa: PwaController = createPwaController(browserDeps())
export const startPwaEarly = (): void => pwa.startEarly()
export const startOfflineReady = (): Promise<void> => pwa.startOffline()
export const retryOfflineReady = (): Promise<void> => pwa.retryOffline()
export const triggerPwaInstall = (): Promise<'accepted' | 'dismissed' | 'unavailable'> => pwa.triggerInstall()
export const dismissSafariImportGuide = (): void => pwa.dismissImportGuide()
export const dismissStandaloneShelfHint = (): void => pwa.dismissStandaloneHint()
