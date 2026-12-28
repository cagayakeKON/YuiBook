import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme, type Session, screen, shell, type WebContents } from 'electron'
import { type Kind, own, PAGES } from './guard.ts'
import { type Box, fitBox, type SettingsStore } from './settings.ts'
import { DESKTOP_ORIGIN } from './shared.ts'

/** 应用里写着的两个外部页面，去系统的浏览器打开。别的网址不开 */
const OUTSIDE = ['https://openrouter.ai/settings/keys', 'https://console.deepgram.com/']

/** 所有窗口都一样：不许自己开新窗口、不许跳去别处、不许嵌别的网页 */
export function guardContents(contents: WebContents, kind: Kind, external: (url: string) => void = (url) => void shell.openExternal(url)): void {
  own(contents, kind)
  contents.setWindowOpenHandler(({ url }) => {
    if (kind === 'app' && OUTSIDE.includes(url)) external(url)
    return { action: 'deny' }
  })
  const stay = (event: { preventDefault(): void; url: string; isMainFrame?: boolean }) => {
    const here = URL.canParse(event.url) ? new URL(event.url) : null
    if (event.isMainFrame === false || here?.origin !== DESKTOP_ORIGIN || !PAGES[kind](here.pathname)) event.preventDefault()
  }
  contents.on('will-navigate', stay)
  contents.on('will-frame-navigate', stay)
  contents.on('will-redirect', stay)
  contents.on('will-attach-webview', (event) => event.preventDefault())
}
const preferences = (session: Session, preload: string, extra: object = {}) => ({
  session,
  preload,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  webviewTag: false,
  navigateOnDragDrop: false,
  spellcheck: false,
  devTools: __CHANNEL__ !== 'release',
  ...extra,
})

const LEAST = { width: 480, height: 480 }
const background = () => (nativeTheme.shouldUseDarkColors ? '#131316' : '#fcf8ff')
const areas = (): Box[] => {
  const main = screen.getPrimaryDisplay()
  return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea)
}

export function openMain(session: Session, settings: SettingsStore, folder: string, icon: string): BrowserWindow {
  const saved = settings.get().window
  const window = new BrowserWindow({
    ...fitBox(saved?.box ?? null, areas(), LEAST, { width: 1280, height: 860 }),
    minWidth: LEAST.width,
    minHeight: LEAST.height,
    title: app.getName(),
    icon,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: background(),
    // 后台播放时，切到下一句靠页面里的定时器，藏起来也不能慢下来
    webPreferences: preferences(session, join(folder, 'preload/app.cjs'), { backgroundThrottling: false }),
  })
  if (saved?.maximized) window.maximize()
  if (saved?.fullscreen) window.setFullScreen(true)
  let timer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (window.isDestroyed() || window.isMinimized()) return
      settings.set({ window: { box: window.getNormalBounds(), maximized: window.isMaximized(), fullscreen: window.isFullScreen() } })
    }, 400)
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) window.on(event as 'resize', save)
  // 拔掉屏幕以后，把窗口挪回还在的那一块
  const back = () => {
    if (window.isDestroyed() || window.isMaximized() || window.isFullScreen()) return
    const now = window.getBounds()
    const fit = fitBox(now, areas(), LEAST, now)
    if (JSON.stringify(fit) !== JSON.stringify(now)) window.setBounds(fit)
  }
  screen.on('display-removed', back)
  screen.on('display-metrics-changed', back)
  window.once('closed', () => {
    clearTimeout(timer)
    screen.off('display-removed', back)
    screen.off('display-metrics-changed', back)
  })
  window.on('page-title-updated', (event) => event.preventDefault())
  return window
}

/** 小窗和快捷查询：没有边框、置顶、不进任务栏 */
export function openPanel(kind: 'mini' | 'quick', session: Session, folder: string, icon: string, size: { width: number; height: number }, at: { x: number; y: number } | null): BrowserWindow {
  const box = at ? fitBox({ ...at, ...size }, areas(), size, size) : size
  const window = new BrowserWindow({
    ...box,
    width: size.width,
    height: size.height,
    icon,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: background(),
    webPreferences: preferences(session, join(folder, `preload/${kind}.cjs`)),
  })
  guardContents(window.webContents, kind)
  void window.loadURL(`${DESKTOP_ORIGIN}/${kind}.html`)
  return window
}
