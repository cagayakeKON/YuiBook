import { describe, expect, test, vi } from 'vitest'
import { type BeforeInstallPromptEvent, canShowInstallInvite, createPwaController, DISMISS_IMPORT_GUIDE_KEY, DISMISS_STANDALONE_HINT_KEY, detectInstallEnvironment, type MediaQueryLike, type PwaDeps, type ServiceWorkerContainerLike, type ServiceWorkerLike, type ServiceWorkerRegistrationLike } from './pwa.ts'

const IPAD_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'
const IPHONE_SAFARI_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
const CHROME_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36'
const EDGE_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0'
const ANDROID_CHROME_UA = 'Mozilla/5.0 (Linux; Android 16; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36'
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:138.0) Gecko/20100101 Firefox/138.0'
const WECHAT_IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

function fakePrompt(outcome: 'accepted' | 'dismissed') {
  const prompt = vi.fn(async () => undefined)
  const preventDefault = vi.fn()
  const event = Object.assign(new Event('beforeinstallprompt'), {
    preventDefault,
    prompt,
    userChoice: Promise.resolve({ outcome }),
  }) as unknown as BeforeInstallPromptEvent
  return { event, prompt, preventDefault }
}

function fakeWorker(initial: ServiceWorkerState): ServiceWorkerLike & { setState(next: ServiceWorkerState): void } {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get state() {
      return state
    },
    postMessage: vi.fn(),
    addEventListener: (_type, listener) => void listeners.add(listener),
    removeEventListener: (_type, listener) => void listeners.delete(listener),
    setState(next) {
      state = next
      for (const listener of [...listeners]) listener()
    },
  }
}

function createDeps(overrides: Partial<PwaDeps> = {}) {
  const target = new EventTarget()
  const docTarget = new EventTarget()
  const storage = memoryStorage()
  const mediaListeners = new Set<(event: { matches: boolean }) => void>()
  let standaloneMatches = false
  const standaloneQuery: MediaQueryLike & { setMatches(value: boolean): void } = {
    get matches() {
      return standaloneMatches
    },
    addEventListener: (_type, listener) => void mediaListeners.add(listener),
    removeEventListener: (_type, listener) => void mediaListeners.delete(listener),
    setMatches(value) {
      standaloneMatches = value
      for (const listener of mediaListeners) listener({ matches: value })
    },
  }
  const deps: PwaDeps = {
    env: detectInstallEnvironment({
      userAgent: CHROME_DESKTOP_UA,
      maxTouchPoints: 0,
      standaloneMedia: false,
      navigatorStandalone: false,
      isSecureContext: true,
      protocol: 'https:',
      hostname: 'books.example.org',
    }),
    swEnabled: true,
    target,
    doc: {
      visibilityState: 'visible',
      addEventListener: (_type, listener) => docTarget.addEventListener('visibilitychange', listener),
      removeEventListener: (_type, listener) => docTarget.removeEventListener('visibilitychange', listener),
    },
    storage,
    serviceWorker: null,
    standaloneQuery,
    ...overrides,
  }
  return { deps, target, storage, standaloneQuery }
}

test('安装提示只在首次具备条件时展示，重开、切换窗口或已安装均不重复，提示本身不拉起系统安装', () => {
  const { deps, target } = createDeps()
  const controller = createPwaController(deps)
  controller.startEarly()
  expect(controller.takeInstallHint()).toBe(false)
  const { event, prompt } = fakePrompt('dismissed')
  target.dispatchEvent(event)
  expect(controller.takeInstallHint()).toBe(true)
  expect(prompt).not.toHaveBeenCalled()
  expect(controller.takeInstallHint()).toBe(false)
  controller.dispose()
  const safari = { ...deps, env: { ...deps.env, guide: 'ios-safari' as const } }
  expect(createPwaController(safari).takeInstallHint()).toBe(false)
  expect(createPwaController({ ...safari, storage: memoryStorage() }).takeInstallHint()).toBe(true)
  expect(createPwaController({ ...safari, storage: null }).takeInstallHint()).toBe(false)
  expect(createPwaController({ ...safari, storage: memoryStorage(), env: { ...safari.env, standalone: true } }).takeInstallHint()).toBe(false)
})

describe('浏览器和设备安装能力识别', () => {
  test('复用 iPad 桌面 UA 识别，准确区分 Safari、内置浏览器、快捷方式浏览器与非安全上下文', () => {
    const check = (userAgent: string, maxTouchPoints = 0, extra: Partial<Parameters<typeof detectInstallEnvironment>[0]> = {}) =>
      detectInstallEnvironment({
        userAgent,
        maxTouchPoints,
        standaloneMedia: false,
        navigatorStandalone: false,
        isSecureContext: true,
        protocol: 'https:',
        hostname: 'books.example.org',
        ...extra,
      })

    expect(check(IPAD_DESKTOP_UA, 5).guide).toBe('ios-safari')
    expect(check(IPAD_DESKTOP_UA, 0).guide).toBe('mac-safari')
    expect(check(IPHONE_SAFARI_UA, 5).guide).toBe('ios-safari')
    expect(check(IPHONE_SAFARI_UA.replace('Safari/604.1', 'CriOS/135.0 Mobile/15E148 Safari/604.1'), 5).guide).toBe('ios-other')
    expect(check(WECHAT_IOS_UA, 5).guide).toBe('embedded')
    expect(check('Mozilla/5.0 (Linux; Android 16; Pixel 7; wv) AppleWebKit/537.36 Chrome/135.0', 5).guide).toBe('embedded')
    expect(check(CHROME_DESKTOP_UA).guide).toBe('desktop-chrome')
    expect(check(EDGE_DESKTOP_UA).guide).toBe('desktop-edge')
    expect(check(ANDROID_CHROME_UA, 5).guide).toBe('android-chrome')
    expect(check(FIREFOX_UA).guide).toBe('shortcut-only')
    expect(check(CHROME_DESKTOP_UA, 0, { isSecureContext: false, protocol: 'http:', hostname: '192.168.1.8' }).secureContext).toBe(false)
    expect(check(CHROME_DESKTOP_UA, 0, { isSecureContext: false, protocol: 'http:', hostname: 'localhost' }).secureContext).toBe(true)
    expect(check(IPHONE_SAFARI_UA, 5, { navigatorStandalone: true }).standalone).toBe(true)
    expect(check(ANDROID_CHROME_UA, 5, { nativeShell: true }).nativeShell).toBe(true)
  })
})

describe('安装事件、Safari 不推断与离线准备解耦', () => {
  test('尽早捕获 beforeinstallprompt，每个事件仅消费一次，处理取消、再次可用和浏览器菜单 appinstalled', async () => {
    const { deps, target } = createDeps({ swEnabled: false })
    const pwa = createPwaController(deps)
    pwa.startEarly()

    const first = fakePrompt('dismissed')
    target.dispatchEvent(first.event)
    expect(first.preventDefault).toHaveBeenCalledTimes(1)
    expect(pwa.getSnapshot().canPrompt).toBe(true)

    const [outcome, duplicate] = await Promise.all([pwa.triggerInstall(), pwa.triggerInstall()])
    expect(outcome).toBe('dismissed')
    expect(duplicate).toBe('unavailable')
    expect(first.prompt).toHaveBeenCalledTimes(1)
    expect(pwa.getSnapshot()).toMatchObject({ canPrompt: false, promptOutcome: 'dismissed', installed: false })
    expect(canShowInstallInvite(pwa.getSnapshot())).toBe(true)

    // 浏览器再次提供安装事件时重新启用直接安装。
    const second = fakePrompt('accepted')
    target.dispatchEvent(second.event)
    expect(pwa.getSnapshot()).toMatchObject({ canPrompt: true, promptOutcome: null })

    // 从浏览器菜单直接安装触发 appinstalled，立即隐藏安装邀请。
    target.dispatchEvent(new Event('appinstalled'))
    expect(pwa.getSnapshot()).toMatchObject({ installed: true, canPrompt: false })
    expect(canShowInstallInvite(pwa.getSnapshot())).toBe(false)
    pwa.dispose()
  })

  test('独立窗口隐藏安装邀请，但保持离线准备状态独立判断；Safari 普通标签页不推断另一入口已安装', () => {
    const { deps, standaloneQuery } = createDeps({
      swEnabled: false,
      env: detectInstallEnvironment({
        userAgent: IPAD_DESKTOP_UA,
        maxTouchPoints: 5,
        standaloneMedia: false,
        navigatorStandalone: false,
        isSecureContext: true,
        protocol: 'https:',
        hostname: 'books.example.org',
      }),
    })
    const pwa = createPwaController(deps)
    pwa.startEarly()
    pwa.dismissImportGuide()
    // 关闭引导后仍保留设置中的帮助，不推断主屏幕应用已安装。
    expect(pwa.getSnapshot().installed).toBe(false)
    expect(canShowInstallInvite(pwa.getSnapshot())).toBe(true)

    standaloneQuery.setMatches(true)
    expect(pwa.getSnapshot().standalone).toBe(true)
    expect(canShowInstallInvite(pwa.getSnapshot())).toBe(false)
    pwa.dispose()
  })

  test('只有在控制器接管且核心缓存校验通过后才显示可离线打开；失败可重试，后台更新不强制刷新', async () => {
    const active = fakeWorker('activated')
    let installing: (ServiceWorkerLike & { setState(next: ServiceWorkerState): void }) | null = null
    let waiting: ServiceWorkerLike | null = null
    const regListeners = new Set<() => void>()
    const registration: ServiceWorkerRegistrationLike = {
      get installing() {
        return installing
      },
      get waiting() {
        return waiting
      },
      get active() {
        return active
      },
      update: vi.fn(async () => undefined),
      addEventListener: (_type, listener) => void regListeners.add(listener),
      removeEventListener: (_type, listener) => void regListeners.delete(listener),
    }
    const swListeners = new Set<() => void>()
    const swContainer: ServiceWorkerContainerLike = {
      controller: active,
      register: vi.fn(async () => registration),
      addEventListener: (_type, listener) => void swListeners.add(listener),
      removeEventListener: (_type, listener) => void swListeners.delete(listener),
    }

    let ok = false
    const persistStorage = vi.fn()
    const probe = vi.fn(async (_worker, mode) => {
      if (mode === 'yuibook-sw-repair') ok = true
      return { ok, version: 'v1', coreCount: 4, cachedCount: ok ? 4 : 3 }
    })
    const { deps } = createDeps({ serviceWorker: swContainer, probe, persistStorage })
    const pwa = createPwaController(deps)

    await pwa.startOffline()
    expect(pwa.getSnapshot().offlineStatus).toBe('failed')
    expect(persistStorage).not.toHaveBeenCalled()

    await pwa.retryOffline()
    expect(pwa.getSnapshot().offlineStatus).toBe('ready')
    expect(persistStorage).toHaveBeenCalledTimes(1)

    // 多窗口静默更新：新版本安装完成后只标记 updateReady，旧版本继续可用。
    const nextWorker = fakeWorker('installing')
    installing = nextWorker
    for (const listener of regListeners) listener()
    waiting = nextWorker
    nextWorker.setState('installed')
    expect(pwa.getSnapshot()).toMatchObject({ offlineStatus: 'ready', updateReady: true })

    // 另一次更新在准备阶段失败（变为 redundant），仍保留旧版本可用状态。
    const brokenWorker = fakeWorker('installing')
    installing = brokenWorker
    for (const listener of regListeners) listener()
    brokenWorker.setState('redundant')
    expect(pwa.getSnapshot()).toMatchObject({ offlineStatus: 'ready', updateReady: false })
    pwa.dispose()
  })

  test('首次安装因空间不足失效后，重试会重新注册并恢复可离线打开', async () => {
    const failedWorker = fakeWorker('installing')
    const deadReg: ServiceWorkerRegistrationLike = {
      get installing() {
        return failedWorker.state === 'redundant' ? null : failedWorker
      },
      waiting: null,
      active: null,
      update: vi.fn(async () => {
        throw new Error('InvalidStateError')
      }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    const goodWorker = fakeWorker('activated')
    const goodReg: ServiceWorkerRegistrationLike = {
      installing: null,
      waiting: null,
      active: goodWorker,
      update: vi.fn(async () => undefined),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    let attempt = 0
    const swContainer: ServiceWorkerContainerLike = {
      get controller() {
        return attempt >= 2 ? goodWorker : null
      },
      register: vi.fn(async () => (++attempt === 1 ? deadReg : goodReg)),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    const { deps } = createDeps({
      serviceWorker: swContainer,
      probe: async () => ({ ok: true, version: 'v1', coreCount: 4, cachedCount: 4 }),
    })
    const pwa = createPwaController(deps)
    const first = pwa.startOffline()
    await Promise.resolve()
    failedWorker.setState('redundant')
    await first
    expect(pwa.getSnapshot().offlineStatus).toBe('failed')

    await pwa.retryOffline()
    expect(swContainer.register).toHaveBeenCalledTimes(2)
    expect(pwa.getSnapshot().offlineStatus).toBe('ready')
    pwa.dispose()
  })

  test('首次引导和独立应用提示的关闭状态只保存在当前浏览器本机', () => {
    const { deps, storage } = createDeps({ swEnabled: false })
    const first = createPwaController(deps)
    expect(first.getSnapshot()).toMatchObject({ dismissedImportGuide: false, dismissedStandaloneHint: false })
    first.dismissImportGuide()
    first.dismissStandaloneHint()
    expect(storage.data.get(DISMISS_IMPORT_GUIDE_KEY)).toBe('1')
    expect(storage.data.get(DISMISS_STANDALONE_HINT_KEY)).toBe('1')

    const second = createPwaController(deps)
    expect(second.getSnapshot()).toMatchObject({ dismissedImportGuide: true, dismissedStandaloneHint: true })
  })
})
