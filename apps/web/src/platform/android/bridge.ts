import type { OpenFilePlugin } from './openFile.ts'

/** 新版 WebView 直接编码字节，避免每个音频块先展开成几十万个字符。 */
export function bytesToBase64(bytes: Uint8Array): string {
  if ('toBase64' in bytes && typeof bytes.toBase64 === 'function') return bytes.toBase64()
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export interface ListenerHandle {
  remove: () => Promise<void> | void
}

export interface YuiBookNativePlugin {
  pickLookupImage?(): Promise<{ uri?: string }>
  saveFile(options: { name: string; content: string; mimeType: string }): Promise<{ saved: boolean; fileName: string; uri: string; downloaded?: boolean; cancelled?: boolean }>
  readerTurnHandled?(options: { session: number; ticket: number }): Promise<void>
  setReaderVolume?(options: { session: number; enabled: boolean }): Promise<void>
  addListener?(name: 'readerTurn', listener: (event: { session: number; delta: number; ticket: number }) => void): ListenerHandle | Promise<ListenerHandle>
  getLayoutMetrics?(): Promise<Record<string, unknown>>
  setSystemBarStyle?(options: { dark: boolean; background?: string }): Promise<void>
  setReaderImmersive?(options: { hidden: boolean }): Promise<void>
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
    OpenFile?: OpenFilePlugin
    App?: CapacitorAppPlugin
  }
}

export function getCapacitor(): CapacitorRuntime | undefined {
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

/** 先注册监听再接管按键，避免旧阅读页退出或页面加载时吞掉音量键。 */
export function bindReaderVolume(session: number, turn: (delta: number) => void) {
  const plugin = nativeBridge()
  if (!plugin?.setReaderVolume || !plugin.addListener) return null
  let active = true
  let enabled = false
  let listener: ListenerHandle | undefined
  const sync = () => {
    void plugin.setReaderVolume?.({ session, enabled }).catch(() => undefined)
  }
  const remove = (h: ListenerHandle) => void Promise.resolve(h.remove()).catch(() => undefined)
  void Promise.resolve(
    plugin.addListener('readerTurn', (event) => {
      if (!active || !enabled || event.session !== session || Math.abs(event.delta) !== 1) return
      turn(event.delta)
      void plugin.readerTurnHandled?.({ session, ticket: event.ticket }).catch(() => undefined)
    }),
  )
    .then((handle) => {
      if (!active) return remove(handle)
      listener = handle
      sync()
    })
    .catch(() => undefined)
  return {
    update(on: boolean, force = false) {
      if (!active || (!force && enabled === on)) return
      enabled = on
      if (listener) sync()
    },
    dispose() {
      active = false
      enabled = false
      if (listener) {
        sync()
        remove(listener)
      }
    },
  }
}

/** 通过 Capacitor 本地流读取照片，避免把大图编码后塞进桥接消息。取消时不读文件。 */
export async function pickNativeLookupImage(): Promise<Blob | null> {
  const plugin = nativeBridge()
  const cap = getCapacitor()
  if (!plugin?.pickLookupImage || !cap?.convertFileSrc) throw new Error('Image picker unavailable')
  const { uri } = await plugin.pickLookupImage()
  if (!uri) return null
  return readNativeContent(uri)
}

/** 只读当前应用的 ContentResolver 流，拒绝文件路径、跨站地址及重定向。 */
export async function readNativeContent(uri: string, signal?: AbortSignal): Promise<Blob> {
  const cap = getCapacitor()
  if (!cap?.convertFileSrc || !uri.startsWith('content://')) throw new Error('Invalid content URI')
  const src = new URL(cap.convertFileSrc(uri))
  if (src.origin !== location.origin || !src.pathname.startsWith('/_capacitor_content_/')) throw new Error('Invalid content location')
  const response = await fetch(src, { cache: 'no-store', credentials: 'omit', redirect: 'error', ...(signal && { signal }) })
  if (!response.ok) throw new Error('Cannot read selected file')
  return response.blob()
}

/** 通过安卓原生插件保存文本文件，解决 Android WebView 中 blob 下载静默失败 */
export async function saveAndroidText(name: string, content: string) {
  const plugin = nativeBridge()
  if (!plugin) throw new Error('app.download')
  const result = await plugin.saveFile({ name, content, mimeType: name.endsWith('.lrc') ? 'application/octet-stream' : 'text/plain' })
  if (result?.cancelled) return
  if (!result?.saved) throw new Error('app.download')
  return result.downloaded ? `Download/${result.fileName}` : result.fileName
}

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

export function setReaderImmersive(hidden: boolean): void {
  void nativeBridge()
    ?.setReaderImmersive?.({ hidden })
    .catch(() => undefined)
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
