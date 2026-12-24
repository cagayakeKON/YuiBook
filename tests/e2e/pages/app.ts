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
  readonly problem = this.get(ids.app.error)
  readonly toast = this.get(ids.app.toast)
  readonly undo = this.get(partOf.action(ids.app.toast))
  readonly nav = { shelf: this.get(ids.app.navShelf), favorites: this.get(ids.app.navFavorites), lookup: this.get(ids.app.navLookup) }
  readonly theme = this.get(ids.app.theme)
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
    language: (code: 'ja' | 'en') => this.get(ids.import.language, code),
    chapters: this.get(ids.import.chapters),
    opening: this.get(ids.import.opening),
    openExisting: this.get(ids.import.openExisting),
    again: this.get(ids.import.importAgain),
    paste: this.get(ids.import.clearFile),
  }
  readonly recording = {
    dialog: this.get(ids.sound.dialog),
    sound: this.file(ids.sound.file),
    lyrics: this.file(ids.sound.lyricsFile),
    clearLyrics: this.get(ids.sound.clearLyrics),
    status: this.get(ids.sound.dialogStatus),
    problems: this.get(ids.sound.badLines),
    submit: this.get(ids.sound.dialogSubmit),
    cancel: this.get(ids.sound.dialogCancel),
  }
  /** 用 AI 对齐：声音面板里的那一行，和开始以前的窗口 */
  readonly align = {
    row: this.get(ids.sound.align),
    dialog: this.get(ids.sound.alignDialog),
    notice: this.get(ids.sound.alignNotice),
    goKey: this.get(ids.sound.alignKey),
    start: this.get(ids.sound.alignStart),
    cancel: this.get(ids.sound.alignCancel),
  }
  /** 用 AI 朗读：第一次问的窗口，选声音，生成一章，重新念 */
  readonly speech = {
    ask: this.get(ids.player.askDialog),
    ai: this.get(ids.player.askAi),
    system: this.get(ids.player.askSystem),
    voices: this.get(ids.player.voiceDialog),
    voice: (name: string) => this.get(ids.player.voiceOption, name),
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
    /** data-id 是一共要做几句 */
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
    dialog: this.get(ids.settings.dialog),
    language: this.get(ids.settings.language),
    languageOption: (code: string) => this.get(partOf.option(ids.settings.language), code),
    theme: (v: 'system' | 'light' | 'dark') => this.get(ids.settings.theme, v),
    close: this.get(ids.settings.close),
    back: this.get(ids.settings.back),
    section: (id: 'look' | 'models' | 'keys' | 'usage') => this.get(ids.settings.section, id),
    /** 打开设置，走到这一类 */
    go: async (id: 'look' | 'models' | 'keys' | 'usage') => {
      await this.settings.open.click()
      await this.settings.section(id).click()
    },
    model: (use: 'text' | 'speech' | 'hear' | 'decide') => this.get(ids.settings.model, use),
    modelOption: (id: string) => this.get(ids.settings.modelOption, id),
    modelOptions: this.get(ids.settings.modelOption),
    modelSearch: this.get(ids.settings.modelSearch),
    modelCount: this.get(ids.settings.modelCount),
    modelRetry: this.get(ids.settings.modelRetry),
    modelNotice: this.get(ids.settings.modelNotice),
    modelKeys: this.get(ids.settings.modelKeys),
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
  readonly mini = {
    bar: this.get(ids.player.mini),
    open: this.get(ids.player.miniOpen),
    toggle: this.get(ids.player.miniToggle),
    close: this.get(ids.player.miniClose),
  }

  async start(path = '/') {
    await this.page.goto(path)
    await expect(this.shelf.root.or(this.reader.root).or(this.reader.missing).or(this.favorites.root).or(this.lookup.root).or(this.problem)).toBeVisible()
  }
  /** 在设置里填上密钥，再关上设置 */
  async connect(service: 'openrouter' | 'deepgram', key: string) {
    await this.settings.go('keys')
    await this.settings.key(service).enter.click()
    await this.settings.typeKey.fill(key)
    await this.settings.connect.click()
    await expect(this.settings.key(service).row).toHaveAttribute('data-state', 'on')
    // 手机上每一类占满画面，先退回去才看得见关闭
    if (await this.settings.back.isVisible()) await this.settings.back.click()
    await this.settings.close.click()
    await expect(this.settings.dialog).toBeHidden()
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
