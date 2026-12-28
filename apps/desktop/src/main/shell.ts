import { app, type BrowserWindow, Menu, type MenuItemConstructorOptions, Notification, nativeImage, nativeTheme, Tray } from 'electron'
import type { Place } from './files.ts'
import { glyph } from './glyphs.ts'
import type { DesktopCommand, DesktopPlaying, DesktopWork } from './shared.ts'
import { spoken, t } from './text.ts'

interface Deps {
  icon: string
  window(): BrowserWindow | null
  show(): void
  go(place: Place): void
  command(command: DesktopCommand): void
  mini(): void
  quit(): void
}

/** 菜单、托盘、任务栏和跳转列表。都只发指令，播放和任务由界面那一份决定 */
export function createShell(deps: Deps) {
  let tray: Tray | null = null
  let playing: DesktopPlaying | null = null
  let work: DesktopWork = { active: 0, done: 0, total: 0, failed: 0, paused: 0, title: '' }
  let drawn = ''
  /** 跳转列表是用哪种语言写的。写一次要几十毫秒，语言没变就不重写 */
  let told = ''

  const controls = (): MenuItemConstructorOptions[] => [
    { id: 'play', label: t(playing?.playing ? 'menu.pause' : 'menu.play'), enabled: playing !== null, click: () => deps.command({ name: playing?.playing ? 'pause' : 'play' }) },
    { id: 'previous', label: t('menu.previous'), enabled: playing?.previous === true, click: () => deps.command({ name: 'previous' }) },
    { id: 'next', label: t('menu.next'), enabled: playing?.next === true, click: () => deps.command({ name: 'next' }) },
  ]
  const place = (label: Parameters<typeof t>[0], to: Place): MenuItemConstructorOptions => ({ label: t(label), click: () => deps.go(to) })

  function menus() {
    const edit = (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'] as const).map((role): MenuItemConstructorOptions => ({ role, label: t(`menu.${role}`) }))
    edit.splice(2, 0, { type: 'separator' })
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        // 快捷键由界面处理：正在打字、输入法选词和弹窗开着时要让开
        { label: t('menu.file'), submenu: [{ ...place('menu.import', 'import'), accelerator: 'Ctrl+O', registerAccelerator: false }, { type: 'separator' }, { label: t('menu.exit'), accelerator: 'Ctrl+Q', click: deps.quit }] },
        { label: t('menu.edit'), submenu: edit },
        {
          label: t('menu.view'),
          submenu: [
            place('menu.shelf', 'shelf'),
            place('menu.favorites', 'favorites'),
            { ...place('menu.lookup', 'lookup'), accelerator: 'Ctrl+K', registerAccelerator: false },
            place('menu.jobs', 'jobs'),
            place('menu.settings', 'settings'),
            { type: 'separator' },
            { role: 'zoomIn', label: t('menu.zoomIn'), accelerator: 'Ctrl+=' },
            { role: 'zoomOut', label: t('menu.zoomOut') },
            { role: 'resetZoom', label: t('menu.zoomReset') },
            { role: 'togglefullscreen', label: t('menu.fullscreen'), accelerator: 'F11' },
          ],
        },
        { label: t('menu.playback'), submenu: [...controls(), { type: 'separator' }, { label: t('menu.mini'), click: deps.mini }] },
      ]),
    )
    tray?.setContextMenu(
      Menu.buildFromTemplate([{ label: t('tray.open'), click: deps.show }, { type: 'separator' }, ...controls(), { label: t('menu.mini'), click: deps.mini }, { type: 'separator' }, place('menu.jobs', 'jobs'), place('menu.import', 'import'), { type: 'separator' }, { label: t('menu.exit'), click: deps.quit }]),
    )
  }
  function taskbar() {
    const window = deps.window()
    if (!window || window.isDestroyed()) return
    // 自己暂停的不算有事，任务栏上不留着
    if (work.active) window.setProgressBar(work.total > 0 ? Math.min(1, work.done / work.total) : 2, { mode: work.total > 0 ? 'normal' : 'indeterminate' })
    else window.setProgressBar(work.failed ? 1 : -1, { mode: work.failed ? 'error' : 'none' })
    const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
    const button = (name: 'previous' | 'play' | 'pause' | 'next', enabled: boolean) => ({ icon: glyph(name, dark), tooltip: t(`menu.${name}`), flags: enabled ? [] : ['disabled'], click: () => deps.command({ name }) })
    window.setThumbarButtons(playing ? [button('previous', playing.previous), button(playing.playing ? 'pause' : 'play', true), button('next', playing.next)] : [])
  }
  /** 位置每秒都在变，按钮和文字没有变就不重画 */
  function draw(force = false) {
    const now = JSON.stringify([playing && [playing.playing, playing.previous, playing.next], work, nativeTheme.shouldUseDarkColorsForSystemIntegratedUI])
    if (!force && now === drawn) return
    drawn = now
    menus()
    taskbar()
    tray?.setToolTip(work.active ? t('tray.working', { count: work.active }) : app.getName())
  }
  nativeTheme.on('updated', () => draw())

  return {
    start() {
      tray = new Tray(nativeImage.createFromPath(deps.icon).resize({ width: 32, height: 32, quality: 'best' }))
      tray.on('click', deps.show)
      draw(true)
    },
    /** 换了界面语言：菜单、跳转列表都重写 */
    relabel() {
      draw(true)
      if (told === spoken()) return
      told = spoken()
      const item = (label: Parameters<typeof t>[0], to: Place) => ({ type: 'task' as const, title: t(label), description: t(label), program: process.execPath, args: app.isPackaged ? `--yuibook=${to}` : `"${app.getAppPath()}" --yuibook=${to}`, iconPath: process.execPath, iconIndex: 0 })
      app.setJumpList([{ type: 'tasks', items: [item('menu.import', 'import'), item('menu.lookup', 'lookup'), item('menu.jobs', 'jobs')] }])
    },
    playing(next: DesktopPlaying | null) {
      playing = next
      draw()
    },
    work(next: DesktopWork) {
      work = next
      draw()
    },
    /** 窗口重新显示以后，任务栏的按钮要再加一次 */
    redraw: () => draw(true),
    notify(title: string, body: string, open: () => void) {
      if (!Notification.isSupported()) return
      const it = new Notification({ title, body, icon: deps.icon, silent: true })
      it.on('click', open)
      it.show()
    },
    stop() {
      tray?.destroy()
      tray = null
    },
  }
}
export type Shell = ReturnType<typeof createShell>
