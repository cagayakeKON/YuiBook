import { type BrowserWindow, clipboard, globalShortcut, nativeImage, nativeTheme, type Session, screen } from 'electron'
import { answer } from './guard.ts'
import { onScope, scopeNow } from './scope.ts'
import type { SettingsStore } from './settings.ts'
import { DESKTOP_CHUNK, type DesktopAnswer, type DesktopCommand, type DesktopLookup, type DesktopPlaying, type MiniState, miniInput, type QuickState, quickInput } from './shared.ts'
import { sectionOf, spoken } from './text.ts'
import { openPanel } from './windows.ts'

interface Deps {
  session: Session
  folder: string
  icon: string
  settings: SettingsStore
  command(command: DesktopCommand): void
  /** 小窗开关了，界面上的按钮要跟着变 */
  miniChanged(open: boolean): void
  submit(): void
  favorite(id: string): void
  openAnswer(id: string): void
  failed(name: string, code: string): void
}

const MINI = 380
const QUICK = 480
/** 迷你播放器和快捷查询。它们没有自己的播放器、队列和数据库，只看状态、发指令 */
export function createPanels(deps: Deps) {
  let mini: BrowserWindow | null = null
  let quick: BrowserWindow | null = null
  let playing: DesktopPlaying | null = null
  let draft: DesktopLookup | null = null
  let sent: DesktopLookup | null = null
  let shown: DesktopAnswer | null = null
  let problem: '' | 'taken' = ''

  const miniState = (): MiniState => ({ playing, dark: nativeTheme.shouldUseDarkColors, language: spoken(), text: sectionOf('mini') })
  const quickState = (): QuickState => ({ draft, answer: shown, dark: nativeTheme.shouldUseDarkColors, language: spoken(), text: sectionOf('quick') })
  const tell = () => {
    if (mini && !mini.isDestroyed()) mini.webContents.send('yuibook:event:mini-state', miniState())
    if (quick && !quick.isDestroyed()) quick.webContents.send('yuibook:event:quick-state', quickState())
  }
  nativeTheme.on('updated', tell)

  /** 上次要的高度。缩放不是整倍数时，读回来的大小会差一点，照读回来的再设会一直变下去 */
  const heights = new WeakMap<BrowserWindow, number>()
  function resize(window: BrowserWindow | null, width: number, height: number) {
    if (!window || window.isDestroyed()) return
    if (heights.get(window) !== height) {
      heights.set(window, height)
      const { x, y } = window.getBounds()
      const { workArea } = screen.getDisplayMatching(window.getBounds())
      const next = Math.min(height, workArea.height)
      window.setBounds({ x, width, height: next, y: Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - next)) })
    }
    if (!window.isVisible()) window.show()
  }
  function openMini() {
    if (mini && !mini.isDestroyed()) {
      mini.show()
      return
    }
    const at = deps.settings.get().mini
    const { workArea } = screen.getPrimaryDisplay()
    mini = openPanel('mini', deps.session, deps.folder, deps.icon, { width: MINI, height: 180 }, at ?? { x: workArea.x + workArea.width - MINI - 20, y: workArea.y + workArea.height - 200 })
    const window = mini
    window.setAlwaysOnTop(true, 'floating')
    window.on('moved', () => {
      const { x, y } = window.getBounds()
      deps.settings.set({ mini: { x, y } })
    })
    window.once('closed', () => {
      if (mini === window) mini = null
      deps.miniChanged(false)
    })
    deps.miniChanged(true)
  }
  /** 只在按下快捷键的这一刻读一次剪贴板。读到什么先给人看，按了查询才发出去 */
  async function readClipboard(): Promise<DesktopLookup | null> {
    const text = (await clipboard.readText()).trim()
    if (text) return { kind: 'text', text: text.slice(0, 2000) }
    if (!(await clipboard.has('image/png'))) return null
    const item = (await clipboard.read()).find((one) => one.types.includes('image/png'))
    const image = item ? nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())) : null
    if (!image || image.isEmpty()) return null
    const { width, height } = image.getSize()
    const most = 2048
    const small = Math.max(width, height) > most ? image.resize(width > height ? { width: most } : { height: most }) : image
    const bytes = new Uint8Array(small.toJPEG(88))
    return bytes.byteLength <= DESKTOP_CHUNK ? { kind: 'image', type: 'image/jpeg', bytes } : null
  }
  function closeQuick() {
    draft = null
    shown = null
    // 关掉窗口，焦点就回到刚才的程序
    quick?.destroy()
    quick = null
  }
  async function openQuick() {
    const who = scopeNow()
    if (!who) return
    const read = await readClipboard().catch(() => null)
    // 读的时候换了账号，就不拿给下一个人看
    if (scopeNow() !== who) return
    draft = read
    shown = null
    if (quick && !quick.isDestroyed()) {
      quick.show()
      quick.focus()
      tell()
      return
    }
    const size = { width: QUICK, height: 260 }
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    quick = openPanel('quick', deps.session, deps.folder, deps.icon, size, { x: Math.round(workArea.x + (workArea.width - size.width) / 2), y: Math.round(workArea.y + workArea.height * 0.2) })
    const window = quick
    window.setAlwaysOnTop(true, 'pop-up-menu')
    window.once('closed', () => {
      if (quick !== window) return
      quick = null
      draft = null
      shown = null
    })
  }
  function bind(): '' | 'taken' {
    globalShortcut.unregisterAll()
    problem = ''
    const { on, keys } = deps.settings.get().lookup
    if (!on) return problem
    let ok = false
    try {
      ok = globalShortcut.register(keys, () => void openQuick()) && globalShortcut.isRegistered(keys)
    } catch {
      // 写法系统不认，和被别的程序占着一样处理
    }
    problem = ok ? '' : 'taken'
    return problem
  }
  // 换了账号：上一个人的草稿和回答马上清掉
  onScope((now, old) => {
    if (now && old && now.space === old.space && now.account === old.account) return
    sent = null
    if (quick) closeQuick()
  })

  answer(
    'mini',
    miniInput,
    {
      read: miniState,
      send: (command) => deps.command(command),
      close: () => mini?.close(),
      resize: ({ height }) => resize(mini, MINI, height),
    },
    deps.failed,
  )
  answer(
    'quick',
    quickInput,
    {
      read: quickState,
      submit(next) {
        sent = next
        draft = next
        shown = { id: '', state: 'asking', title: '', lines: [], favorite: null, problem: '' }
        tell()
        deps.submit()
      },
      favorite: () => shown && deps.favorite(shown.id),
      open() {
        const id = shown?.id ?? ''
        closeQuick()
        deps.openAnswer(id)
      },
      close: closeQuick,
      resize: ({ height }) => resize(quick, QUICK, height),
    },
    deps.failed,
  )

  return {
    bind,
    problem: () => problem,
    openMini,
    closeMini: () => mini?.close(),
    miniOpen: () => mini !== null && !mini.isDestroyed(),
    playing(next: DesktopPlaying | null) {
      playing = next
      tell()
    },
    /** 主窗口来取一次要查的。取走就没有了，重新打开页面不会再查一遍 */
    take(): DesktopLookup | null {
      const it = sent
      sent = null
      return it
    },
    show(next: DesktopAnswer | null) {
      if (!quick || quick.isDestroyed()) return
      shown = next
      tell()
    },
    relabel: tell,
    openQuick,
    stop() {
      globalShortcut.unregisterAll()
      mini?.destroy()
      quick?.destroy()
    },
  }
}
export type Panels = ReturnType<typeof createPanels>
