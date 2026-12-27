import type { SpeechEvents } from '../types.ts'

export interface NativeVoice {
  name: string
  lang: string
}

export interface SpeechEventPayload {
  type: 'start' | 'end' | 'error'
  id: string
  reason?: string
}

export interface ListenerHandle {
  remove: () => Promise<void> | void
}

export interface YuiBookNativePlugin {
  pickLookupImage?(): Promise<{ uri?: string }>
  saveFile(options: { name: string; content: string; mimeType: string }): Promise<{ saved: boolean; fileName: string; uri: string }>
  getVoices(): Promise<{ ready: boolean; voices: NativeVoice[] }>
  speak(options: { text: string; lang: string; rate: number }): Promise<{ started: boolean; id?: string; reason?: string }>
  stopSpeech(): Promise<void>
  getLayoutMetrics?(): Promise<Record<string, unknown>>
  setSystemBarStyle?(options: { dark: boolean; background?: string }): Promise<void>
  addListener(eventName: 'speechEvent', listener: (event: SpeechEventPayload) => void): ListenerHandle | Promise<ListenerHandle>
  addListener(eventName: 'voicesChanged', listener: (event: { ready: boolean }) => void): ListenerHandle | Promise<ListenerHandle>
}

export interface CapacitorAppPlugin {
  addListener(eventName: 'backButton', listener: (event: { canGoBack: boolean }) => void): ListenerHandle | Promise<ListenerHandle>
  minimizeApp(): Promise<void>
}

export interface CapacitorRuntime {
  convertFileSrc?(uri: string): string
  isNativePlatform?: () => boolean
  getPlatform?: () => string
  Plugins?: {
    YuiBook?: YuiBookNativePlugin
    App?: CapacitorAppPlugin
  }
}

function getCapacitor(): CapacitorRuntime | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { Capacitor?: CapacitorRuntime }).Capacitor
}

/** 当前是否运行在 Capacitor 打包的安卓原生外壳中 */
export function isAndroidNative(): boolean {
  const cap = getCapacitor()
  if (!cap) return false
  if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return false
  if (typeof cap.getPlatform === 'function') return cap.getPlatform() === 'android'
  return true
}

export function nativeBridge(): YuiBookNativePlugin | null {
  return isAndroidNative() ? (getCapacitor()?.Plugins?.YuiBook ?? null) : null
}

/** 通过 Capacitor 本地流读取照片，避免把大图编码后塞进桥接消息。取消时不读文件。 */
export async function pickNativeLookupImage(): Promise<Blob | null> {
  const plugin = nativeBridge()
  const cap = getCapacitor()
  if (!plugin?.pickLookupImage || !cap?.convertFileSrc) throw new Error('Image picker unavailable')
  const { uri } = await plugin.pickLookupImage()
  if (!uri) return null
  if (!uri.startsWith('content://')) throw new Error('Invalid image URI')
  const src = new URL(cap.convertFileSrc(uri))
  if (src.origin !== location.origin || !src.pathname.startsWith('/_capacitor_content_/')) throw new Error('Invalid image location')
  const response = await fetch(src, { cache: 'no-store', credentials: 'omit', redirect: 'error' })
  if (!response.ok) throw new Error('Cannot read selected image')
  return response.blob()
}

/** 通过安卓原生插件保存文本文件，解决 Android WebView 中 blob 下载静默失败 */
export async function saveNativeFile(name: string, content: string, mimeType = 'application/octet-stream'): Promise<boolean> {
  const plugin = nativeBridge()
  if (!plugin) return false
  const result = await plugin.saveFile({ name, content, mimeType })
  return Boolean(result?.saved)
}

/** 接管安卓系统返回键：先交给浏览器历史栈与 useBackLayer 逐层关闭弹窗/返回页面，根页面时退到后台 */
export function bindAndroidBackButton(): () => void {
  if (!isAndroidNative()) return () => undefined
  const app = getCapacitor()?.Plugins?.App
  if (!app) return () => undefined
  let disposed = false
  let handle: ListenerHandle | null = null
  try {
    void Promise.resolve(
      app.addListener('backButton', ({ canGoBack }) => {
        const atRoot = window.location.pathname === '/' && !window.location.search && !window.location.hash
        const hasLayer = Number(window.history.state?.layers ?? 0) > 0
        if (canGoBack || hasLayer || !atRoot) {
          window.history.back()
        } else {
          void app.minimizeApp()
        }
      }),
    )
      .then((listener) => {
        if (disposed) void listener?.remove?.()
        else handle = listener ?? null
      })
      .catch(() => undefined)
  } catch {
    // 忽略旧版容器或未就绪插件的监听异常
  }

  return () => {
    disposed = true
    if (handle) void handle.remove()
  }
}

let cachedVoices: NativeVoice[] = []
let ttsHooked = false
const voiceListeners = new Set<() => void>()
let activeTurn = 0
let activeId: string | null = null
let activeCallbacks: SpeechEvents | null = null
let activeStarted = false
let activeSettled = false

function resetActive() {
  activeId = null
  activeCallbacks = null
  activeStarted = false
  activeSettled = false
}

async function refreshVoices(plugin: YuiBookNativePlugin) {
  try {
    const res = await plugin.getVoices()
    cachedVoices = Array.isArray(res?.voices) ? res.voices : []
    for (const listener of voiceListeners) listener()
  } catch {
    // 语音引擎尚未就绪时保持空名单，等待 voicesChanged 通知
  }
}

function ensureTtsHooked(plugin: YuiBookNativePlugin) {
  if (ttsHooked) return
  ttsHooked = true
  void refreshVoices(plugin)
  try {
    void Promise.resolve(
      plugin.addListener('voicesChanged', () => {
        void refreshVoices(plugin)
      }),
    ).catch(() => undefined)
    void Promise.resolve(
      plugin.addListener('speechEvent', (event) => {
        if (!activeCallbacks || !event?.id || event.id !== activeId || activeSettled) return
        if (event.type === 'start') {
          if (activeStarted) return
          activeStarted = true
          activeCallbacks.onStart?.()
          return
        }
        if (event.type === 'end') {
          const cb = activeCallbacks
          activeSettled = true
          resetActive()
          cb.onEnd()
          return
        }
        if (event.type === 'error') {
          const cb = activeCallbacks
          activeSettled = true
          resetActive()
          cb.onError?.({ reason: event.reason })
        }
      }),
    ).catch(() => undefined)
  } catch {
    // 原生监听注册失败时静默降级
  }
}

export function nativeVoiceName(lang: string): string | null {
  const plugin = nativeBridge()
  if (!plugin) return null
  ensureTtsHooked(plugin)
  const target = lang.replace('_', '-').toLowerCase()
  const found = cachedVoices.find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(target))
  return found?.name ?? null
}

export function nativeOnVoices(listener: () => void): () => void {
  const plugin = nativeBridge()
  if (!plugin) return () => undefined
  ensureTtsHooked(plugin)
  voiceListeners.add(listener)
  void refreshVoices(plugin)
  return () => {
    voiceListeners.delete(listener)
  }
}

export function nativeSpeak(text: string, lang: string, rate: number, callbacks: SpeechEvents): boolean {
  const plugin = nativeBridge()
  if (!plugin) return false
  ensureTtsHooked(plugin)
  const turn = ++activeTurn
  resetActive()
  activeCallbacks = callbacks
  void plugin
    .speak({ text, lang, rate })
    .then((res) => {
      if (turn !== activeTurn) return
      if (!res?.started || !res.id) {
        const cb = activeCallbacks
        activeSettled = true
        resetActive()
        cb?.onError?.({ reason: res?.reason ?? 'speech-unavailable' })
        return
      }
      activeId = res.id
    })
    .catch((cause) => {
      if (turn !== activeTurn || activeSettled) return
      const cb = activeCallbacks
      activeSettled = true
      resetActive()
      cb?.onError?.({ cause })
    })
  return true
}

export function nativeSilence(): void {
  activeTurn++
  resetActive()
  const plugin = nativeBridge()
  if (plugin) void plugin.stopSpeech().catch(() => undefined)
}

/** 同步安卓状态栏与导航栏图标深浅色，适配应用内手动深浅主题切换 */
export function syncNativeSystemBars(dark: boolean, background?: string): void {
  const plugin = nativeBridge()
  if (!plugin?.setSystemBarStyle) return
  void plugin.setSystemBarStyle({ dark, ...(background ? { background } : {}) }).catch(() => undefined)
}

/** 向原生请求一次当前安全区与 IME 指标，确保页面重载后立即拿到 --safe-* 与 data-ime */
export function syncNativeLayoutMetrics(): void {
  const plugin = nativeBridge()
  if (!plugin?.getLayoutMetrics) return
  void plugin.getLayoutMetrics().catch(() => undefined)
}

/** 仅供测试清理模块级状态 */
export function resetAndroidBridgeForTest(): void {
  cachedVoices = []
  ttsHooked = false
  voiceListeners.clear()
  activeTurn = 0
  resetActive()
}
