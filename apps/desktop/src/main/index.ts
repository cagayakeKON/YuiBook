import { existsSync, mkdirSync, readdirSync, statfsSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { app, type BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, powerMonitor, powerSaveBlocker, safeStorage, session, shell as system, utilityProcess } from 'electron'
import { z } from 'zod'
import { createSettled, writeWhole } from './disk.ts'
import { createFiles, EXTENSIONS, type Place, readLaunch } from './files.ts'
import { allowed, answer } from './guard.ts'
import { createJobs } from './jobs.ts'
import { createLeave } from './leave.ts'
import { listAssets, serveLocal } from './local.ts'
import { createPanels } from './panels.ts'
import { APP_ID, PARTITION, useProfile } from './profile.ts'
import { createRemote, redirected } from './remote.ts'
import { onScope, requireSpace, scopeNow, setScope } from './scope.ts'
import { openSecrets } from './secrets.ts'
import { openSettings } from './settings.ts'
import { DESKTOP_ORIGIN, type DesktopEvents, type DesktopPlaying, type DesktopSettings, type DesktopStorage, type DesktopWork, desktopInput } from './shared.ts'
import { createShell } from './shell.ts'
import { readSignature, startInstaller } from './signature.ts'
import { speak, spoken, t } from './text.ts'
import { createUpdate } from './update.ts'
import { guardContents, openMain } from './windows.ts'

const data = useProfile()
const given = { argv: process.argv.slice(1), cwd: process.cwd() }
app.enableSandbox()
// 第二次启动只把要打开的东西交给已经开着的那一个。那一个可能还在启动，先记着
const knocks: unknown[] = []
let knock = (extra: unknown) => void knocks.push(extra)
app.on('second-instance', (_event, _argv, _cwd, extra) => knock(extra))
if (app.requestSingleInstanceLock(given)) app.whenReady().then(run).catch(broken)
else app.exit(0)

function broken(error: unknown) {
  if (__CHANNEL__ !== 'release') console.error(error)
  dialog.showErrorBox(t('error.title'), t('error.body'))
  app.exit(1)
}

/** 网页只能用这几样。摄像头、麦克风、定位和系统通知都不给；不让屏幕一直亮着 */
const PERMISSIONS = new Set(['clipboard-sanitized-write', 'persistent-storage', 'fullscreen'])
const PATIENCE = 30_000

async function run() {
  const folder = app.getAppPath()
  const icon = join(folder, 'dist/icon.png')
  const settings = openSettings(join(data, 'desktop.json'))
  speak(settings.get().language)
  const assets = listAssets(join(folder, 'dist/web'))
  if (!assets.files.has('/index.html')) throw new Error('assets')
  const own = session.fromPartition(PARTITION)
  const secrets = await openSecrets(join(data, 'secrets.bin'), {
    ready: () => safeStorage.isAsyncEncryptionAvailable(),
    lock: (text) => safeStorage.encryptStringAsync(text),
    open: async (bytes) => (await safeStorage.decryptStringAsync(bytes)).result,
    settled: createSettled(join(data, 'Local State')),
  })

  // —— 网络：本机的一份从安装包里拿，别处的由 remote.ts 决定发不发
  const remote = createRemote({ secrets, send: (url, init) => own.fetch(url, init as Parameters<typeof own.fetch>[1]), origin: DESKTOP_ORIGIN })
  own.protocol.handle('https', async (request) => {
    if (new URL(request.url).origin === DESKTOP_ORIGIN) return serveLocal(assets, request)
    try {
      return await remote({ method: request.method, url: request.url, headers: request.headers, body: request.body as ReadableStream<Uint8Array<ArrayBuffer>> | null, from: (request as Request & { initiatorOrigin?: string }).initiatorOrigin ?? '' })
    } catch (error) {
      return /redirect/i.test(error instanceof Error ? error.message : '') ? redirected(request.url) : Response.error()
    }
  })
  own.webRequest.onBeforeRequest({ urls: ['http://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*', 'file://*/*'] }, (_, done) => done({ cancel: true }))
  own.setPermissionRequestHandler((contents, permission, done, { isMainFrame, requestingUrl }) => done(PERMISSIONS.has(permission) && isMainFrame && contents === window?.webContents && new URL(requestingUrl).origin === DESKTOP_ORIGIN))
  own.setPermissionCheckHandler((contents, permission, origin) => PERMISSIONS.has(permission) && contents === window?.webContents && URL.canParse(origin) && new URL(origin).origin === DESKTOP_ORIGIN)
  own.setDevicePermissionHandler(() => false)
  own.on('will-download', (event) => event.preventDefault())
  // 登录的 Cookie 平时要等半分钟才写盘，刚登录就断电会变成没登录，正在做的传输也停在“需要登录”
  let cookies: NodeJS.Timeout | undefined
  own.cookies.on('changed', () => {
    clearTimeout(cookies)
    cookies = setTimeout(() => void own.cookies.flushStore().catch(() => undefined), 200)
  })

  let window: BrowserWindow | null = null
  let ready = false
  let going: Exclude<Place, 'import'> | null = null
  let playing: DesktopPlaying | null = null
  let work: DesktopWork = { active: 0, done: 0, total: 0, failed: 0, paused: 0, title: '' }
  let awake: number | null = null
  let ending = 0
  const alive = () => window !== null && !window.isDestroyed()
  const tell = <K extends keyof DesktopEvents>(name: K, value: DesktopEvents[K]) => {
    if (window && !window.isDestroyed() && ready) window.webContents.send(`yuibook:event:${name}`, value)
  }
  const failed = (name: string, code: string) => {
    if (__CHANNEL__ !== 'release') console.error('yuibook', name, code)
  }
  const show = () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    shell.redraw()
  }

  const files = createFiles(() => tell('files', null))
  const cacheRoot = () => settings.get().cache ?? join(data, 'cache')
  const jobs = createJobs({
    fork: () => utilityProcess.fork(join(folder, 'dist/worker.mjs'), [], { serviceName: 'YuiBook Worker', stdio: __CHANNEL__ === 'release' ? 'ignore' : 'inherit' }),
    root: join(data, 'jobs'),
    cache: cacheRoot,
    secrets,
    onTransfer: (row) => row.space === scopeNow()?.space && tell('transfer', row),
    onAi: (row) => row.space === scopeNow()?.space && tell('ai', row),
    onBusy: keepAwake,
    onRestart: () => tell('resume', null),
    failed: (code) => failed('worker', code),
  })
  const update = createUpdate({
    version: __VERSION__,
    appId: APP_ID,
    feed: __FEED__,
    trust: { publisher: __PUBLISHER__, pinned: __THUMBPRINT__ },
    folder: () => join(data, 'updates'),
    state: join(data, 'update.json'),
    fetch: (url, init) => net.fetch(url, init as Parameters<typeof net.fetch>[1]),
    online: () => net.isOnline(),
    signature: readSignature,
    async launch(path) {
      await jobs.stop(PATIENCE)
      try {
        await startInstaller(path)
      } catch (error) {
        jobs.start()
        throw error
      }
      // 先让界面收到回答，再退出。安装程序会等应用关好
      setTimeout(() => void leave.commit(), 200)
    },
    hold: (on) => jobs.hold(on),
    tell: (state) => tell('update', state),
  })
  const leave = createLeave({
    alive: () => alive() && ready,
    ask: (request) => tell('quit', request),
    stay: () => tell('stay', null),
    hold: (on) => jobs.hold(on),
    async confirm() {
      show()
      const options = { type: 'warning', title: app.getName(), message: t('quit.title'), detail: t('quit.body'), buttons: [t('quit.stay'), t('quit.leave')], defaultId: 0, cancelId: 0, noLink: true } as const
      return (await (alive() ? dialog.showMessageBox(window as BrowserWindow, { ...options, buttons: [...options.buttons] }) : dialog.showMessageBox({ ...options, buttons: [...options.buttons] }))).response === 1
    },
    async finish() {
      panels.stop()
      shell.stop()
      if (alive()) window?.hide()
      await jobs.stop(PATIENCE)
    },
    leave: () => app.quit(),
  })
  const shell = createShell({
    icon,
    window: () => window,
    show,
    go,
    command: (command) => tell('command', command),
    mini: () => panels.openMini(),
    quit: () => void leave.quit(),
  })
  const panels = createPanels({
    session: own,
    folder: join(folder, 'dist'),
    icon,
    settings,
    command(command) {
      if (command.name === 'show') show()
      tell('command', command)
    },
    miniChanged: (open) => tell('mini', { open }),
    submit: () => tell('lookup', null),
    favorite: (id) => tell('lookupFavorite', { id }),
    openAnswer(id) {
      show()
      tell('lookupOpen', { id })
    },
    failed,
  })

  /** 播放和正在处理的任务才拦着电脑休眠。屏幕照常可以关 */
  function keepAwake() {
    const needed = playing?.playing === true || work.active > 0 || jobs.active()
    if (needed && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
    else if (!needed && awake !== null) {
      powerSaveBlocker.stop(awake)
      awake = null
    }
  }
  function go(place: Place) {
    show()
    if (place === 'import') return void pick()
    if (ready) tell('go', { to: place })
    else going = place
  }
  async function pick(): Promise<boolean> {
    if (!window || window.isDestroyed()) return false
    const chosen = await dialog.showOpenDialog(window, { title: t('files.pick'), properties: ['openFile', 'multiSelections'], filters: [{ name: t('files.all'), extensions: EXTENSIONS }] })
    return files.add(chosen.filePaths) > 0
  }
  function open(launch: ReturnType<typeof readLaunch>) {
    files.add(launch.files)
    if (launch.go) go(launch.go)
  }
  const settingsNow = (): DesktopSettings => ({ quickLookup: { ...settings.get().lookup, problem: panels.problem() }, notifications: settings.get().notifications })
  async function storage(): Promise<DesktopStorage> {
    const { bytes } = await jobs.call('cacheUse')
    const at = cacheRoot()
    const { bavail, bsize } = statfsSync(existsSync(at) ? at : data)
    return { library: size(join(data, 'Partitions')) + size(join(data, 'jobs')), cache: bytes, cacheDir: at, custom: settings.get().cache !== null, free: bavail * bsize }
  }
  async function moveCache(next: string | null) {
    const old = settings.get().cache
    settings.set({ cache: next })
    try {
      await jobs.cache()
    } catch (error) {
      settings.set({ cache: old })
      await jobs.cache()
      throw error
    }
  }

  onScope((now, old) => {
    if (now && old && now.space === old.space && now.server === old.server && now.account === old.account) return
    // 换了人：给出去的文件记号作废，托盘和小窗不再显示上一个人的内容
    files.revoke()
    playing = null
    work = { active: 0, done: 0, total: 0, failed: 0, paused: 0, title: '' }
    shell.playing(null)
    shell.work(work)
    panels.playing(null)
    keepAwake()
  })

  answer(
    'app',
    desktopInput,
    {
      async enter(next) {
        setScope(next)
        // 归属表在 IndexedDB 里马上写好，localStorage 平时要等几秒。刚换账号就断电的话两边对不上，所以立刻写
        own.flushStorageData()
        void own.cookies.flushStore().catch(() => undefined)
        await jobs.enter(next)
        return { version: __VERSION__, channel: __CHANNEL__, secure: secrets.ready }
      },
      language({ language }) {
        speak(language)
        settings.set({ language: spoken() })
        shell.relabel()
        panels.relabel()
      },
      ready() {
        ready = true
        if (files.pending()) tell('files', null)
        if (going) tell('go', { to: going })
        going = null
      },

      keyTails: ({ space }) => requireSpace(space) && secrets.keys.tails(space),
      keySave: ({ space, service, secret }) => requireSpace(space) && secrets.keys.save(space, service, secret),
      keyRemove: async ({ space, service }) => requireSpace(space) && { undo: await secrets.keys.remove(space, service) },
      keyRestore: ({ space, service, undo }) => requireSpace(space) && secrets.keys.restore(space, service, undo),

      sessionFind: ({ server }) => secrets.sessions.find(here().space, server),
      sessionHold: ({ server, account, handle }) => secrets.sessions.hold(server, account, handle),
      sessionBind: ({ space, server, account, handle }) => secrets.sessions.bind(space, server, account, handle),
      sessionDrop: ({ server, space, keepBackground }) => secrets.sessions.drop(server, space ?? here().space, keepBackground),
      sessionHas: ({ space, server }) => secrets.sessions.background(space, server) !== null,

      filesPick: pick,
      filesNext: files.next,
      filesRead: ({ handle, offset, length }) => files.read(handle, offset, length),
      filesClose: ({ handle }) => files.close(handle),
      async fileSave({ name, text }) {
        if (!window) return false
        // biome-ignore lint/suspicious/noControlCharactersInRegex: Windows 的文件名不能有这些
        const safe = name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').slice(0, 150)
        const { filePath } = await dialog.showSaveDialog(window, { defaultPath: join(app.getPath('downloads'), safe) })
        if (!filePath) return false
        writeWhole(filePath, text)
        return true
      },

      playing(next) {
        playing = next
        shell.playing(next)
        panels.playing(next)
        keepAwake()
      },
      work(next) {
        const [old, stopped] = [work, next.failed + next.paused > work.failed + work.paused]
        // 付费任务的运行许可在 localStorage 里，Chromium 要过几秒才写盘。被强行结束时丢了，就会当成人停下的
        if (next.active !== old.active || stopped) own.flushStorageData()
        work = next
        shell.work(next)
        keepAwake()
        // 全部停下来以后才说一次，人正看着窗口时不说
        if (!old.active || next.active || window?.isFocused() || !settings.get().notifications) return
        const who = scopeNow()
        shell.notify(t(stopped ? 'notify.attention' : 'notify.done'), next.title || t('notify.open'), () => {
          const now = scopeNow()
          if (now && who && now.space === who.space && now.server === who.server && now.account === who.account) go('jobs')
        })
      },
      theme({ mode, background }) {
        nativeTheme.themeSource = mode
        window?.setBackgroundColor(background)
      },
      mini: ({ open: wanted }) => (wanted ? panels.openMini() : panels.closeMini()),

      storageInfo: storage,
      async cachePick() {
        if (!window) return storage()
        const chosen = (await dialog.showOpenDialog(window, { title: t('files.cache'), properties: ['openDirectory', 'createDirectory'] })).filePaths[0]
        // 在选中的位置再开一个自己的文件夹，清理时碰不到用户别的文件
        if (chosen) await moveCache(chosen.endsWith('YuiBook Cache') ? chosen : join(chosen, 'YuiBook Cache'))
        return storage()
      },
      async cacheReset() {
        await moveCache(null)
        return storage()
      },
      async cacheClear() {
        await jobs.call('cacheClear')
        return storage()
      },
      async cacheReveal() {
        mkdirSync(cacheRoot(), { recursive: true })
        await system.openPath(cacheRoot())
      },
      settingsRead: settingsNow,
      settingsWrite({ quickLookup, notifications }) {
        settings.set({ ...(quickLookup && { lookup: quickLookup }), ...(notifications !== undefined && { notifications }) })
        if (quickLookup) panels.bind()
        return settingsNow()
      },

      stageBegin: (input) => requireSpace(input.space) && jobs.call('stageBegin', input),
      stageWrite: (input) => requireSpace(input.space) && jobs.call('stageWrite', input),
      stageCommit: (input) => requireSpace(input.space) && jobs.call('stageCommit', input),
      stageAbort: (input) => requireSpace(input.space) && jobs.call('stageAbort', input),
      transferAdd(input) {
        // 只传给现在登录着的那一台
        if (requireSpace(input.space).server !== input.server) throw new Error('space.changed')
        return jobs.call('transferAdd', input)
      },
      transferRead: (input) => requireSpace(input.space) && jobs.call('transferRead', input),
      transferPause: (input) => requireSpace(input.space) && jobs.call('transferPause', input),
      transferResume: (input) => requireSpace(input.space) && jobs.call('transferResume', input),
      transferCancel: (input) => requireSpace(input.space) && jobs.call('transferCancel', input),
      transferStatus: (input) => requireSpace(input.space) && jobs.call('transferStatus', input),
      transferList: (input) => requireSpace(input.space) && jobs.call('transferList', input),
      transferAck: (input) => requireSpace(input.space) && jobs.call('transferAck', input),
      aiAdd(input) {
        requireSpace(input.space)
        own.flushStorageData()
        return jobs.call('aiAdd', input)
      },
      aiPause: (input) => requireSpace(input.space) && jobs.call('aiPause', input),
      aiResume: (input) => requireSpace(input.space) && jobs.call('aiResume', input),
      aiCancel: (input) => requireSpace(input.space) && jobs.call('aiCancel', input),
      aiStatus: (input) => requireSpace(input.space) && jobs.call('aiStatus', input),
      aiList: (input) => requireSpace(input.space) && jobs.call('aiList', input),
      aiAck: (input) => requireSpace(input.space) && jobs.call('aiAck', input),
      aiResult: (input) => requireSpace(input.space) && jobs.call('aiResult', input),
      aiDrop: (input) => requireSpace(input.space) && jobs.call('aiDrop', input),
      workPause: (input) => requireSpace(input.space) && jobs.call('pauseSpace', input),

      quitReady({ id, ok }) {
        own.flushStorageData()
        leave.answer(id, ok)
      },
      updateStatus: update.state,
      updateCheck: ({ manual }) => update.check(manual),
      updatePrepare: ({ target }) => update.prepare(target),
      updateInstall: ({ target }) => update.install(target),
      updateRelease: update.release,

      lookupTake: panels.take,
      lookupShow: panels.show,
    },
    failed,
  )
  ipcMain.handle('yuibook:drop', (event, paths: unknown) => {
    const read = z.array(z.string().max(32_000)).max(50).safeParse(paths)
    return allowed(event, 'app') && read.success ? files.add(read.data) : 0
  })

  knock = (extra) => {
    const read = z.object({ argv: z.array(z.string().max(32_000)).max(200), cwd: z.string().max(32_000) }).safeParse(extra)
    show()
    if (read.success) open(readLaunch(read.data.argv, read.data.cwd))
  }
  app.on('before-quit', (event) => {
    if (leave.leaving()) return
    event.preventDefault()
    void leave.quit()
  })
  // 关掉窗口不等于退出，由 leave 决定
  app.on('window-all-closed', () => undefined)
  powerMonitor.on('resume', () => {
    void jobs.wake()
    tell('resume', null)
  })

  // 自带的几扇窗之外，谁都开不出新的
  app.on('web-contents-created', (_, contents) => {
    if (contents.getType() !== 'window') contents.close()
  })
  Menu.setApplicationMenu(null)
  jobs.start()
  shell.start()
  panels.bind()
  const crashes: number[] = []
  const main = openMain(own, settings, join(folder, 'dist'), icon)
  window = main
  guardContents(main.webContents, 'app')
  main.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return
    ready = false
    setScope(null)
    void update.release()
  })
  main.webContents.on('render-process-gone', () => {
    ready = false
    setScope(null)
    leave.lost()
    if (leave.leaving()) return
    const now = Date.now()
    crashes.push(now)
    while ((crashes[0] ?? now) < now - 60_000) crashes.shift()
    if (crashes.length <= 3) setTimeout(() => alive() && main.webContents.reload(), 500)
  })
  main.on('query-session-end', () => {
    // 正在关机：不拦，进度一直都在写
    ending = Date.now()
  })
  main.on('close', (event) => {
    if (leave.leaving() || Date.now() - ending < 30_000) return
    event.preventDefault()
    if (playing?.playing || work.active || jobs.active()) {
      main.hide()
      if (!settings.get().hidden) shell.notify(t('tray.hidden'), t('tray.hiddenBody'), show)
      settings.set({ hidden: true })
    } else void leave.quit()
  })
  main.once('ready-to-show', () => main.show())
  main.on('show', () => shell.redraw())
  open(readLaunch(given.argv, given.cwd))
  for (const extra of knocks.splice(0)) knock(extra)
  void main.loadURL(`${DESKTOP_ORIGIN}/`)
}

const here = () => scopeNow() ?? never()
function never(): never {
  throw new Error('space.changed')
}
function size(path: string): number {
  if (!existsSync(path)) return 0
  let bytes = 0
  for (const entry of readdirSync(path, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    try {
      bytes += statSync(entry.parentPath + sep + entry.name).size
    } catch {
      // 数到一半被数据库换掉的
    }
  }
  return bytes
}
