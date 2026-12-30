import { expect, type Page } from '@playwright/test'
import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'
import { Favorites } from './favorites.ts'
import { Jobs } from './jobs.ts'
import { Lookup } from './lookup.ts'
import { Reader } from './reader.ts'
import { Shelf } from './shelf.ts'
import { Usage } from './usage.ts'

/** 整个应用：导航、提示条、设置、导入，还有每一个画面 */
export class App extends Base {
  readonly shelf: Shelf
  readonly reader: Reader
  readonly favorites: Favorites
  readonly lookup: Lookup
  readonly jobs: Jobs
  readonly usage: Usage
  constructor(page: Page) {
    super(page)
    this.shelf = new Shelf(page)
    this.reader = new Reader(page)
    this.favorites = new Favorites(page)
    this.lookup = new Lookup(page)
    this.jobs = new Jobs(page)
    this.usage = new Usage(page)
  }
  readonly logCopy = this.get(ids.app.logCopy)
  readonly critical = this.get(ids.app.critical)
  readonly criticalClose = this.get(ids.app.criticalClose)
  readonly reload = this.get(ids.app.reload)
  readonly problem = this.get(ids.app.error)
  readonly toast = this.get(ids.app.toast)
  readonly toastAction = this.get(partOf.action(ids.app.toast))
  readonly undo = this.toastAction
  readonly tabs = this.get(ids.app.tabs)
  readonly nav = { shelf: this.get(ids.app.navShelf), favorites: this.get(ids.app.navFavorites), lookup: this.get(ids.app.navLookup), settings: this.get(ids.app.settings) }
  readonly rail = this.get(ids.app.rail)
  readonly openImport = this.get(ids.app.import)
  readonly importing = {
    dialog: this.get(ids.import.dialog),
    title: this.get(ids.import.title),
    author: this.get(ids.import.author),
    text: this.get(ids.import.text),
    file: this.file(ids.import.file),
    status: this.get(ids.import.status),
    submit: this.get(ids.import.submit),
    cancel: this.get(ids.import.cancel),
    explanation: this.get(ids.import.explainLanguage),
    explanationOption: (code: string) => this.get(partOf.option(ids.import.explainLanguage), code),
    language: (code: 'ja' | 'en') => this.get(ids.import.language, code),
    chapters: this.get(ids.import.chapters),
    opening: this.get(ids.import.opening),
    openExisting: this.get(ids.import.openExisting),
    again: this.get(ids.import.importAgain),
    paste: this.get(ids.import.clearFile),
    retryFile: this.get(ids.import.retryFile),
    progress: this.get(ids.import.progress),
    pdfNote: this.get(ids.import.pdfNote),
    pdfNotice: this.get(ids.import.pdfNotice),
    pdfOptions: this.get(ids.import.pdfOptions),
    pdfDirection: (value: 'auto' | 'horizontal' | 'vertical') => this.get(ids.import.pdfDirection, value),
    pdfMargins: this.get(ids.import.pdfMargins),
    pdfReflow: this.get(ids.import.pdfReflow),
  }
  readonly pwa = {
    fromSettings: async () => {
      await expect(this.settings.root).toBeVisible()
      if (await this.settings.page.isVisible()) await this.settings.section('stored').click()
      else await this.settings.section('look').click()
      await this.pwa.settingsRow.click()
    },
    installButton: this.get(ids.pwa.installButton),
    howToButton: this.get(ids.pwa.howToButton),
    settingsRow: this.get(ids.pwa.settingsRow),
    offlineStatus: this.get(ids.pwa.offlineStatus),
    offlineRetry: this.get(ids.pwa.offlineRetry),
    updateNotice: this.get(ids.pwa.updateNotice),
    guideSteps: this.get(ids.pwa.guideSteps),
    importGuide: this.get(ids.pwa.importGuide),
    importStepsToggle: this.get(ids.pwa.importStepsToggle),
    importContinue: this.get(ids.pwa.importContinue),
    importSyncToggle: this.get(ids.pwa.importSyncToggle),
    syncPanel: this.get(ids.pwa.syncPanel),
    syncRecords: this.get(ids.pwa.syncRecords),
    syncUploads: this.get(ids.pwa.syncUploads),
    syncSignIn: this.get(ids.pwa.syncSignIn),
    syncNow: this.get(ids.pwa.syncNow),
    syncAccount: this.get(ids.pwa.syncAccount),
    syncCloud: this.get(ids.pwa.syncCloud),
    syncJobs: this.get(ids.pwa.syncJobs),
    standaloneHint: this.get(ids.pwa.standaloneHint),
    standaloneSignIn: this.get(ids.pwa.standaloneSignIn),
    standaloneDismiss: this.get(ids.pwa.standaloneDismiss),
  }
  readonly recording = {
    dialog: this.get(ids.sound.dialog),
    fix: this.get(ids.sound.fixMissing),
    sound: this.file(ids.sound.file),
    lyrics: this.file(ids.sound.lyricsFile),
    clearLyrics: this.get(ids.sound.clearLyrics),
    status: this.get(ids.sound.dialogStatus),
    problems: this.get(ids.sound.badLines),
    submit: this.get(ids.sound.dialogSubmit),
    setup: this.get(ids.sound.setup),
    cancel: this.get(ids.sound.dialogCancel),
  }
  /** 用 AI 对齐：声音面板里的那一行，和开始以前的窗口 */
  readonly align = {
    row: this.get(ids.sound.align),
    dialog: this.get(ids.sound.alignDialog),
    notice: this.get(ids.sound.alignNotice),
    goKey: this.get(ids.sound.alignKey),
    start: this.get(ids.sound.alignStart),
    assist: this.get(ids.sound.alignAssist),
    cancel: this.get(ids.sound.alignCancel),
  }
  /** 用 AI 朗读：第一次问的窗口，选声音，生成一章，重新念 */
  readonly speech = {
    ask: this.get(ids.player.askDialog),
    ai: this.get(ids.player.askAi),
    cancel: this.get(ids.player.askCancel),
    voices: this.get(ids.player.voiceDialog),
    voice: (name: string) => this.get(ids.player.voiceOption, name),
    trial: (name: string) => this.get(ids.player.voiceTrial, name),
    voicesClose: this.get(ids.player.voiceClose),
    redo: this.get(ids.player.redo),
  }
  /** 提前准备几章的窗口 */
  readonly prepare = {
    dialog: this.get(ids.prepare.dialog),
    kind: (v: 'explain' | 'speech') => this.get(ids.prepare.kind, v),
    quick: (v: 'here' | 'onward' | 'all') => this.get(ids.prepare.quick, v),
    chapter: (id: string) => this.get(ids.prepare.chapter, id),
    speed: (v: 'flex' | 'fast') => this.get(ids.prepare.speed, v),
    /** data-id 是原文句数，data-explain 与 data-speech 是各自待做的量 */
    sum: this.get(ids.prepare.sum),
    more: this.get(ids.prepare.more),
    againExplain: this.get(ids.prepare.againExplain),
    againSpeech: this.get(ids.prepare.againSpeech),
    cancel: this.get(ids.prepare.cancel),
    start: this.get(ids.prepare.start),
    setup: this.get(ids.prepare.setup),
  }
  /** 移除花钱做过解释、朗读的书时问的窗口 */
  readonly removing = {
    dialog: this.get(ids.shelf.removeDialog),
    stored: (v: 'keep' | 'drop') => this.get(ids.shelf.removeStored, v),
    submit: this.get(ids.shelf.removeSubmit),
    cancel: this.get(ids.shelf.removeCancel),
  }
  readonly settings = {
    open: this.get(ids.app.settings),
    /** 宽屏侧栏的齿轮，正带着红点 */
    alerted: this.get(ids.app.settings).and(this.page.locator('[data-alert]')),
    dialog: this.get(ids.settings.dialog),
    page: this.get(ids.settings.page),
    root: this.get(ids.settings.dialog).or(this.get(ids.settings.page)),
    /** 从主导航进入的设置可直接切回书架，快捷入口仍关弹窗。 */
    dismiss: async () => {
      if (await this.settings.sheet.isVisible()) await this.settings.sheetClose.click()
      if (await this.settings.page.isVisible()) await this.nav.shelf.click()
      else await this.settings.close.click()
      await expect(this.settings.root).toBeHidden()
    },
    language: this.get(ids.settings.language),
    native: this.get(ids.settings.nativeLanguage),
    preview: this.get(ids.settings.preview),
    displayMode: this.get(ids.settings.displayMode),
    chooseMode: async (mode: 'system' | 'light' | 'dark') => {
      const phone = await this.settings.phone.isVisible()
      if (phone) await this.settings.displayMode.click()
      await this.settings.theme(mode).click()
      if (phone) await this.settings.sheetClose.click()
    },
    nativeOption: (code: string) => this.get(partOf.option(ids.settings.nativeLanguage), code),
    languageOption: (code: string) => this.get(partOf.option(ids.settings.language), code),
    theme: (v: 'system' | 'light' | 'dark') => this.get(ids.settings.theme, v),
    quotes: this.get(ids.settings.quotes),
    phone: this.get(ids.settings.page).and(this.page.locator(':not([data-desktop])')),
    modelKeys: this.get(ids.settings.modelKeys),
    desktop: this.get(ids.settings.page).and(this.page.locator('[data-desktop]')),
    colors: this.get(ids.settings.colors),
    showPalette: async () => {
      if (!(await this.settings.themeColor('book').isVisible())) await this.settings.colors.click()
    },
    colorApply: this.get(ids.settings.colorApply),
    colorHex: this.get(ids.settings.colorHex),
    keyConfirm: this.get(ids.settings.keyConfirm),
    keyCancel: this.get(ids.settings.keyCancel),
    themeColor: (id: string) => this.get(ids.settings.themeColor, id),
    themeColorCustom: this.get(ids.settings.themeColorCustom),
    themeColorValue: this.get(ids.settings.themeColorValue),
    close: this.get(ids.settings.close),
    back: this.get(ids.settings.back),
    section: (id: 'account' | 'look' | 'models' | 'keys' | 'usage' | 'diagnostics' | 'stored' | 'updates') => this.get(ids.settings.section, id),
    /** 打开设置，走到这一类。窄屏设置首页直接列出语言、外观和服务密钥。 */
    go: async (id: 'account' | 'look' | 'models' | 'keys' | 'usage' | 'diagnostics' | 'stored' | 'updates') => {
      await this.settings.open.click()
      if (id === 'look') {
        const row = this.settings.section('look')
        await expect(row.or(this.settings.displayMode).first()).toBeVisible()
        if (await row.isVisible()) await row.click()
        return
      }
      if (id === 'keys') {
        await expect(this.settings.page.or(this.settings.dialog).first()).toBeVisible()
        if (await this.settings.desktop.isVisible()) {
          await this.settings.section('models').click()
          await this.settings.modelKeys.click()
          return
        }
      }
      await this.settings.section(id).click()
    },
    aiGroup: (id: 'text' | 'speech' | 'align') => this.get(ids.settings.aiGroup, id),
    aiProvider: (id: 'openrouter' | 'deepgram') => this.get(ids.settings.aiProvider, id),
    aiUsage: this.get(ids.settings.aiUsage),
    sheet: this.get(ids.settings.sheet),
    sheetHandle: this.get(ids.settings.sheetHandle),
    sheetClose: this.get(ids.settings.sheetClose),
    /** 手机 AI 设置按用途折叠，必要时先展开对应用途再返回模型行。 */
    revealModel: async (use: 'text' | 'speech' | 'hear' | 'decide') => {
      const group = use === 'text' ? 'text' : use === 'speech' ? 'speech' : 'align'
      const header = this.settings.aiGroup(group)
      if ((await header.isVisible()) && (await header.getAttribute('aria-expanded')) !== 'true') await header.click()
      return this.settings.model(use)
    },
    model: (use: 'text' | 'speech' | 'hear' | 'decide') => this.get(ids.settings.model, use),
    modelOption: (id: string) => this.get(ids.settings.modelOption, id),
    modelOptions: this.get(ids.settings.modelOption),
    modelSearch: this.get(ids.settings.modelSearch),
    modelCount: this.get(ids.settings.modelCount),
    modelRetry: this.get(ids.settings.modelRetry),
    modelNotice: this.get(ids.settings.modelNotice),
    modelReset: this.get(ids.settings.modelReset),
    trial: this.get(ids.settings.trial),
    trialRun: this.get(ids.settings.trialRun),
    voice: this.get(ids.settings.voice),
    /** 两把密钥 */
    key: (id: 'openrouter' | 'deepgram') => ({ row: this.get(ids.settings.key, id), enter: this.get(ids.settings.keyEnter, id), disconnect: this.get(ids.settings.keyDisconnect, id) }),
    typeKey: this.get(ids.settings.keyInput),
    connect: this.get(ids.settings.keyConnect),
    keyStatus: this.get(ids.settings.keyStatus),
    createKey: this.get(ids.settings.keyCreate),
  }
  /** 账号：设置里的那一类，和登录、注册的弹窗 */
  readonly account = {
    signIn: this.get(ids.account.signIn),
    haveCode: this.get(ids.account.haveCode),
    email: this.get(ids.account.email),
    notice: this.get(ids.account.notice),
    again: this.get(ids.account.again),
    device: (kind: string) => this.get(ids.account.device, kind),
    devices: this.get(ids.account.device),
    remove: this.get(ids.account.deviceRemove),
    change: this.get(ids.account.change),
    leave: this.get(ids.account.leave),
    /** 上次什么时候同步。data-id 是现在的样子：done、offline、expired */
    sync: this.get(ids.account.sync),
    syncNow: this.get(ids.account.syncNow),
    elsewhere: this.get(ids.account.elsewhere),
    /** 手机书架顶上“要重新登录”“云端放不下了”的入口。宽屏上是齿轮的红点，见 settings.alerted */
    expired: this.get(ids.account.expired),
    full: this.get(ids.account.full),
    /** 云端空间：每本书占多少，移除了的能彻底删掉 */
    cloud: this.get(ids.account.cloud),
    cloudUsed: this.get(ids.account.cloudUsed),
    cloudBook: (id: string) => this.get(ids.account.cloudBook, id),
    cloudDelete: (id: string) => this.get(ids.account.cloudDelete, id),
    cloudDialog: this.get(ids.account.cloudDialog),
    cloudSubmit: this.get(ids.account.cloudSubmit),
    people: this.get(ids.account.people),
    invite: this.get(ids.account.invite),
    link: this.get(ids.account.link),
    linkValue: this.get(ids.account.linkValue),
    copy: this.get(ids.account.copy),
    /** 'new' 是刚做好的那一个 */
    inviteRow: (id: string) => this.get(ids.account.inviteRow, id),
    takeBack: this.get(ids.account.takeBack),
    person: (email: string) => this.get(ids.account.person, email),
    reset: this.get(ids.account.reset),
    dialog: this.get(ids.account.dialog),
    emailInput: this.get(ids.account.emailInput),
    password: this.get(ids.account.passwordInput),
    now: this.get(ids.account.nowInput),
    code: this.get(ids.account.codeInput),
    status: this.get(ids.account.status),
    submit: this.get(ids.account.submit),
    cancel: this.get(ids.account.cancel),
    forgot: this.get(ids.account.forgot),
    back: this.get(ids.account.loginBack),
    passwordToggle: this.get(ids.account.displayPassword),
    separate: this.get(ids.account.separate),
  }
  /** 同步用哪一台服务器：设置里的那一行，登录窗口里写的，和选的窗口 */
  readonly server = {
    open: this.get(ids.server.open),
    target: this.get(ids.server.target),
    fromLink: this.get(ids.server.fromLink),
    dialog: this.get(ids.server.dialog),
    /** data-id 是正在用的地址，here 是这个网站 */
    now: this.get(ids.server.now),
    reset: this.get(ids.server.reset),
    choice: (v: 'here' | 'custom') => this.get(ids.server.choice, v),
    address: this.get(ids.server.address),
    test: this.get(ids.server.test),
    /** data-state 是试得怎么样 */
    status: this.get(ids.server.status),
    save: this.get(ids.server.save),
    cancel: this.get(ids.server.cancel),
    from: this.get(ids.server.from),
    to: this.get(ids.server.to),
    unsent: this.get(ids.server.unsent),
    retry: this.get(ids.server.retry),
    confirm: this.get(ids.server.confirm),
  }
  /** 设置里的“连接的应用”，和手动登记的窗口 */
  readonly apps = {
    open: this.get(ids.apps.open),
    door: this.file(ids.apps.door),
    address: this.get(ids.apps.address),
    app: (name: string) => this.get(ids.apps.app, name),
    disconnect: this.get(ids.apps.disconnect),
    changes: this.get(ids.apps.change),
    undo: this.get(ids.apps.undo),
    details: this.get(ids.apps.details),
    confirm: this.get(ids.apps.confirm),
    older: this.get(ids.apps.older),
    manual: this.get(ids.apps.manual),
    dialog: this.get(ids.apps.dialog),
    name: this.get(ids.apps.name),
    redirect: this.get(ids.apps.redirect),
    status: this.get(ids.apps.status),
    submit: this.get(ids.apps.submit),
    id: this.get(ids.apps.id),
    secret: this.get(ids.apps.secret),
  }
  /** 外面的 AI 来连接时打开的那一页 */
  readonly consent = {
    page: this.get(ids.consent.page),
    who: this.get(ids.consent.who),
    scope: (id: 'records:read' | 'records:add' | 'records:edit' | 'text:read') => this.get(ids.consent.scope, id),
    local: this.get(ids.consent.local),
    no: this.get(ids.consent.no),
    yes: this.get(ids.consent.yes),
    restore: this.get(ids.consent.restore),
    addOnly: this.get(ids.consent.addOnly),
    email: this.get(ids.consent.email),
    password: this.get(ids.consent.password),
    status: this.get(ids.consent.status),
    submit: this.get(ids.consent.submit),
  }
  readonly mini = {
    bar: this.get(ids.player.mini),
    open: this.get(ids.player.miniOpen),
    toggle: this.get(ids.player.miniToggle),
    next: this.get(ids.player.miniNext),
    close: this.get(ids.player.miniClose),
  }

  offline = false
  /** 打开时要先取好的（字体、词表）都到了再断网 */
  async goOffline(withSampleTables = false) {
    // 书架空闲以后才取词表。网络先安静半秒并不保证这两次请求已经开始。
    if (withSampleTables) await this.page.waitForFunction(() => ['ja', 'en'].every((lang) => performance.getEntriesByName(new URL('/words/' + lang + '.bin', location.href).href).length > 0))
    await this.page.evaluate(() => document.fonts.ready)
    await this.page.waitForLoadState('networkidle')
    this.offline = true
    await this.page.context().setOffline(true)
  }

  async start(path = '/') {
    await this.page.goto(path)
    await expect(this.shelf.root.or(this.reader.root).or(this.reader.missing).or(this.favorites.root).or(this.lookup.root).or(this.settings.page).or(this.problem)).toBeVisible()
  }
  /** 在设置里填上密钥，再关上设置 */
  async connect(service: 'openrouter' | 'deepgram', key: string) {
    await this.settings.go('keys')
    await this.settings.key(service).enter.click()
    await this.settings.typeKey.fill(key)
    await this.settings.connect.click()
    await expect(this.settings.key(service).row).toHaveAttribute('data-state', 'on')
    await this.settings.dismiss()
  }
  async openBook(id: string) {
    await this.start(`/read/${id}`)
    await expect(this.reader.root).toHaveAttribute('data-id', id)
    return this.reader
  }
  /** 关掉再打开。等存好了再关，和人的动作一样有一点间隔 */
  async reopen() {
    await this.page.evaluate(() => new Promise((done) => setTimeout(done, 600)))
    await this.start(new URL(this.page.url()).pathname)
  }
  /** 整套颜色里的主色 */
  color = () => this.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary'))
  /** 放过哪些声音 */
  heard = () => this.page.evaluate(() => (window as unknown as { heard: string[] }).heard)
}
