import { join as pathOf } from 'node:path'
import { serverLink, someone } from '../../fakes/links.ts'
import { FakeServices, GOOD } from '../../fakes/services.ts'
import { pdfFile, troubled } from '../../files/pdf.ts'
import { file } from '../../files/rain.ts'
import { large, type lyrics, partly, recording, spoken, wrong } from '../../files/recording.ts'
import { another, join, signIn } from '../accounts.ts'
import { Outside } from '../outside.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'
import { axeProblems, emptySides, layoutProblems } from './look.ts'

/** 导入那本小书并打开。第二次来时书架上已经有了 */
async function openRain(app: App) {
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  await expect(app.reader.root.or(app.importing.openExisting)).toBeVisible()
  if (await app.importing.openExisting.isVisible()) await app.importing.openExisting.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
}

/** 打开配录音的窗口。给了歌词就把录音和歌词都选上 */
async function addRecording(app: App, words?: ReturnType<typeof lyrics>) {
  const { sound } = app.reader
  await app.reader.openSound()
  // 快捷面板只能上传。第二次来时已经配上了，就照用户的走法去“声音与朗读”里换一份
  await expect(sound.upload.or(sound.voice('recording'))).toBeVisible()
  if (await sound.upload.isVisible()) await sound.upload.click()
  else {
    await sound.settings.click()
    await sound.replace.click()
  }
  if (!words) return
  await app.recording.sound.setInputFiles(recording())
  await app.recording.lyrics.setInputFiles(words)
  await expect(app.recording.status).not.toHaveAttribute('data-state', 'loading')
  await expect(app.recording.status).toContainText(/\d/)
}
async function recordingOffer(app: App) {
  await new FakeServices().listen(app.page.context())
  await addRecording(app)
  await app.recording.sound.setInputFiles((await spoken()).file)
  await expect(app.recording.submit).toBeEnabled()
  if (await app.recording.setup.isVisible()) {
    await app.recording.setup.click()
    const { enter, row } = app.settings.key('deepgram')
    await enter.click()
    await app.settings.typeKey.fill(GOOD.deepgram)
    await app.settings.connect.click()
    await expect(row).toHaveAttribute('data-state', 'on')
    if (await app.settings.phone.isVisible()) await app.settings.back.click()
    else await app.settings.close.click()
    await expect(app.settings.root).toBeHidden()
  }
  await expect(app.recording.setup).toBeHidden()
}
/** 配上只有录音的那种，打开声音面板。第二次来时已经配好了 */
async function onlySound(app: App) {
  await new FakeServices().listen(app.page.context())
  await app.reader.openAudioSettings()
  if (await app.reader.sound.upload.isVisible()) {
    await app.reader.sound.upload.click()
    await app.recording.sound.setInputFiles((await spoken()).file)
    await app.recording.submit.click()
    await expect(app.recording.dialog).toBeHidden()
    await app.reader.openAudioSettings()
  }
  await expect(app.align.row).toBeVisible()
}
/** 用管理员的链接登录，再打开“账号”。第二次来时已经登录了 */
async function openAccount(app: App) {
  await app.settings.go('account')
  if (await app.account.signIn.isVisible()) {
    await app.page.goto(await serverLink('invite', '--admin'))
    await app.account.emailInput.fill(someone('a.rather.long.name.for.an.account'))
    await app.account.password.fill('correct horse battery')
    await app.account.submit.click()
    await expect(app.account.dialog).toHaveCount(0)
    await app.settings.go('account')
  }
  await expect(app.account.devices).toHaveCount(1)
}
/** 另一台设备上导入了书、配了录音，这一台还没有下载。第二次来时已经是这样了 */
async function inCloud(app: App): Promise<string> {
  // 要开两台设备，还要传录音
  test.setTimeout(90_000)
  await app.settings.go('account')
  const isNew = await app.account.signIn.isVisible()
  await app.settings.dismiss()
  if (isNew) {
    const browser = app.page.context().browser()
    if (!browser) throw new Error('开不了第二台设备')
    const me = someone()
    const other = await another(browser)
    await join(other, me)
    await openRain(other)
    await addRecording(other)
    await other.recording.sound.setInputFiles(large('big.m4b', 5))
    await other.recording.submit.click()
    await signIn(app, me)
    await expect(app.account.dialog).toHaveCount(0)
    // 手机上设置占满整页，要回到书架才看得到封面
    if (await app.settings.page.isVisible()) await app.settings.dismiss()
    const pseudo = new URL(app.page.url()).searchParams.has('pseudo')
    await expect(app.shelf.cloudBadges).toHaveCount(1, { timeout: 25_000 })
    await other.page.context().close()
    await app.start(pseudo ? '/?pseudo' : '/')
  }
  const badge = app.shelf.cloudBadges
  await expect(badge).toHaveAttribute('data-state', 'away')
  await badge.scrollIntoViewIfNeeded()
  return (await badge.getAttribute('data-id')) ?? ''
}
/** 正在下载、没下载完的样子。真的下载停在半路，画面才留得住 */
async function downloading(app: App, state: 'running' | 'failed') {
  const id = await inCloud(app)
  await app.page.context().route('**/api/files/parts/**', () => undefined)
  await app.jobs.pretend([{ id: `download/${id}`, kind: 'download', bookId: id, state, done: 4_600_000, total: 9_100_000, ...(state === 'failed' && { error: 'cloud.broken' }) }])
  await expect(app.shelf.cloudBadges).toHaveAttribute('data-state', state === 'failed' ? 'bad' : 'going')
}
/** 登录好，Claude 已经连上、存过几次，打开“连接的应用”。第二次来时都有了 */
async function openApps(app: App) {
  await openAccount(app)
  await app.apps.open.click()
  await expect(app.apps.door).toBeAttached()
  if (await app.apps.app('Claude').isVisible()) return
  const { page } = app
  const claude = await Outside.register(page)
  await claude.listen(page)
  await page.goto(claude.address)
  await app.consent.yes.click()
  await claude.finish(page)
  await app.start()
  await Outside.register(page, 'Gemini', 'https://oauth-redirect.googleusercontent.com/r/x')
  await app.settings.go('account')
  // 在设置内准备历史，避免首页收到新收藏时的“查看”提示盖住记录。提示及跳转由 apps.spec.ts 验证。
  for (const word of ['硝子戸', '石段', '水瓜', '蜻蛉', '夕立']) await claude.save(word)
  await claude.save('風鈴', '縁側')
  await app.apps.open.click()
  await expect(app.apps.changes).toHaveCount(5)
  await expect(app.toast).toBeHidden()
}
/** Claude 来连接，打开授权的那一页。假语言的那一遍，地址后面也带上，再从问服务器的话里去掉 */
async function asking(app: App, name = 'Claude', redirect?: string) {
  const { page } = app
  const pseudo = new URL(page.url()).searchParams.has('pseudo')
  await openAccount(app)
  await page.goto((await Outside.register(page, name, redirect)).address)
  await expect(app.consent.page).toHaveAttribute('data-state', 'ask')
  if (!pseudo) return
  await page.route('**/api/apps/ask', (route) => route.continue({ postData: route.request().postData()?.replace('&pseudo', '') ?? '' }))
  await page.goto(`${page.url()}&pseudo`)
  await expect(app.consent.page).toHaveAttribute('data-state', 'ask')
}
/** 换到这一种，打开最前面那一条的详情 */
async function openFirst({ favorites }: App, kind: 'sentence' | 'grammar') {
  await favorites.kind(kind).click()
  await favorites.open((await favorites.items.first().getAttribute('data-id')) ?? '')
}
/** 一条收藏，两台设备上的笔记不一样 */
async function twoNotes(app: App) {
  await openAccount(app)
  await app.page.evaluate(async () => {
    const now = Date.now()
    const { epoch } = await (await fetch('/api/sync/pull?after=0')).json()
    const favorite = { id: 'two', v: 1, kind: 'word', lang: 'ja', text: '夕立', reading: 'ゆうだち', meaning: '傍晚的骤雨', source: { from: 'own' }, createdAt: 1, updatedAt: now }
    const note = { id: 'two', v: 1, updatedAt: now, text: '夏天傍晚突然下的大雨。\n「夕立が来そうだ」', others: ['和「にわか雨」不一样，只说夏天的。'] }
    const changes = Object.entries({ favorites: favorite, notes: note }).map(([collection, record]) => ({ collection, id: 'two', seq: 0, at: now, record }))
    await fetch('/api/sync/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ epoch, changes }) })
  })
  const pseudo = new URL(app.page.url()).searchParams.has('pseudo')
  await app.start(`/favorites${pseudo ? '?pseudo' : ''}`)
  await app.favorites.open('夕立')
  await expect(app.lookup.twoNotes).toBeVisible()
}
const alignJob = (state: string, more = {}) => ({ id: 'align/rasho', kind: 'align' as const, bookId: 'rasho', state, done: 50, total: 93, cost: 1.12, ...more })
/** 打开设置，填上 OpenRouter 的密钥。第二次来时可能已经连着 */
async function addKey(app: App, typed: string, service: 'openrouter' | 'deepgram' = 'openrouter') {
  await new FakeServices().listen(app.page.context())
  await app.settings.go('keys')
  const { row, enter } = app.settings.key(service)
  await expect(row).not.toHaveAttribute('data-state', 'loading')
  if ((await row.getAttribute('data-state')) === 'on') return
  await enter.click()
  await app.settings.typeKey.fill(typed)
  await app.settings.connect.click()
}
/** 填好密钥，打开一本没有录音的书 */
async function speaking(app: App) {
  await addKey(app, GOOD.openrouter)
  await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')
  await app.start('/read/rasho')
}
/** 接上 AI，回到书架 */
async function connected(app: App): Promise<FakeServices> {
  // 要填密钥、有的还要导入一本书，前后做两遍，比别的画面慢
  test.setTimeout(90_000)
  const services = new FakeServices()
  await services.listen(app.page.context())
  await app.settings.go('keys')
  const { row, enter } = app.settings.key('openrouter')
  await expect(row).not.toHaveAttribute('data-state', 'loading')
  if ((await row.getAttribute('data-state')) !== 'on') {
    await enter.click()
    await app.settings.typeKey.fill(GOOD.openrouter)
    await app.settings.connect.click()
    await expect(row).toHaveAttribute('data-state', 'on')
  }
  await app.settings.dismiss()
  return services
}
/** 接上 AI，点开导入的书里的一句 */
async function explaining(app: App, change: (services: FakeServices) => unknown = () => undefined) {
  change(await connected(app))
  await openRain(app)
  // 不朗读，免得先问要不要用 AI 朗读
  await app.reader.tapTo('quiet')
  if (!(await app.reader.analysis.isVisible())) await app.reader.word('c002-0002', 0).click()
}
/** 一张画出来的图片 */
async function picture(app: App) {
  const data = await app.page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 640 })
    const pen = canvas.getContext('2d')
    if (pen) {
      pen.fillStyle = '#dcd6c8'
      pen.fillRect(0, 0, 480, 640)
    }
    return canvas.toDataURL('image/png').split(',')[1] ?? ''
  })
  return { name: 'shop.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}
/** 放进一年的用量，打开看 */
async function openUsage(app: App) {
  await app.usage.pretend()
  await app.settings.go('usage')
  await expect(app.usage.chart).toBeVisible()
}
/** 选中第三句里的几个词 */
async function choose(app: App, from: number, to: number) {
  await app.reader.turnTo('c001-0003')
  await app.reader.select('c001-0003', from, to)
  await expect(app.reader.selection.note).toBeInViewport({ ratio: 1 })
}
/** 任务画面里几种样子各放一件 */
async function openJobs(app: App) {
  const align = (bookId: string, state: string, more = {}) => ({ id: `align/${bookId}`, kind: 'align' as const, bookId, state, done: 56, total: 100, cost: 2.31, ...more })
  await app.jobs.pretend([
    align('yume', 'running', { activity: { stage: 'recognize', sending: 2, waiting: 1, alignment: { heard: 56, pieces: 90, written: 0, chapters: 10 } } }),
    align('oz', 'paused', { error: 'openrouter.credit' }),
    align('alice', 'failed', { error: 'busy' }),
    align('neko', 'waiting', { done: 0, cost: 0 }),
    align('rasho', 'done'),
  ])
  await app.jobs.entry.click()
  await expect(app.jobs.rows).toHaveCount(5)
}
/** 每个画面怎么走到。pseudo 时地址后面多一个 ?pseudo */
const SCREENS: Record<string, { path: string; go?: (app: App) => Promise<unknown>; shot?: true; fill?: true }> = {
  shelf: { path: '/', shot: true, fill: true },
  shelfSearch: { path: '/', go: (app) => app.shelf.find('夢') },
  shelfMenu: { path: '/', go: (app) => app.shelf.openMenu('yume') },
  shelfEmpty: {
    path: '/',
    go: async (app) => {
      // 第二次打开时已经是空的
      if (await app.shelf.empty.isVisible()) return
      for (const id of ['yume', 'rasho', 'ginga', 'neko', 'oz', 'alice']) {
        await app.shelf.menu(id, 'Remove')
        await expect(app.shelf.book(id)).toHaveCount(0)
      }
    },
  },
  editBook: { path: '/', go: (app) => app.shelf.menu('rasho', 'Edit') },
  cover: { path: '/', go: (app) => app.shelf.menu('rasho', 'Cover') },
  import: { path: '/', go: (app) => app.openImport.click() },
  importPaste: {
    path: '/',
    go: async (app) => {
      await app.openImport.click()
      await app.importing.paste.click()
      await app.importing.text.fill('雨が降っている。')
    },
  },
  importFile: {
    path: '/',
    go: async (app) => {
      await app.openImport.click()
      await app.importing.file.setInputFiles(file())
      await expect(app.importing.chapters).toBeVisible()
    },
  },
  importPdf: {
    path: '/',
    go: async (app) => {
      await app.openImport.click()
      await app.importing.file.setInputFiles(pdfFile(troubled()))
      await expect(app.importing.pdfNotice).toBeVisible()
      await app.importing.pdfOptions.click()
      // 展开到一半就去点开关，整段不能被带着横着滚
      await app.importing.pdfReflow.focus()
      await app.importing.pdfReflow.scrollIntoViewIfNeeded()
      expect(await app.importing.dialog.evaluate((el) => [...el.querySelectorAll('.MuiAccordion-root *')].filter((e) => e.scrollLeft !== 0).length)).toBe(0)
      // 底下的按钮盖住半个下拉框时，工具会把露出来的那一半当成它的大小，所以滚到正中间再看
      await app.importing.explanation.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    },
  },
  contents: { path: '/', go: (app) => openRain(app).then(() => app.reader.contents.open.click()) },
  bookmarks: {
    path: '/',
    go: async (app) => {
      await openRain(app)
      for (const chapter of ['c003', 'c004']) {
        await app.reader.goTo(chapter)
        // 第二次来时已经夹好了
        if ((await app.reader.bookmarks.toggle.getAttribute('aria-pressed')) === 'false') await app.reader.bookmarks.toggle.click()
        await expect(app.reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
      }
      await app.reader.openBookmarks()
      await expect(app.reader.bookmarks.items).toHaveCount(2)
    },
  },
  bookmarksEmpty: { path: '/', go: (app) => openRain(app).then(() => app.reader.openBookmarks()) },
  chapter: { path: '/', go: (app) => openRain(app).then(() => app.reader.goTo('c003')) },
  settings: { path: '/', go: (app) => app.settings.open.click() },
  settingsUpdates: { path: '/', go: (app) => app.settings.go('updates') },
  accountIn: { path: '/', go: openAccount },
  cloudAway: { path: '/', go: (app) => inCloud(app).then(() => undefined) },
  cloudGoing: { path: '/', go: (app) => downloading(app, 'running') },
  cloudStopped: { path: '/', go: (app) => downloading(app, 'failed') },
  // 快满了，有一本是移除了的
  cloudSpace: {
    path: '/',
    go: async (app) => {
      await app.page.context().route('**/api/files/space', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ used: 19 * 1024 ** 3, limit: 20 * 1024 ** 3 }) }))
      await app.settings.go('account')
      if (await app.account.signIn.isVisible()) {
        await app.settings.dismiss()
        await app.shelf.menu(await inCloud(app), 'Remove')
        await app.settings.go('account')
      }
      await app.account.cloud.click()
      await expect(app.account.notice).toBeVisible()
      await expect(app.account.cloudUsed).toContainText('19 GB')
    },
  },
  accountApps: { path: '/', go: openApps },
  accountAppsNew: {
    path: '/',
    go: async (app) => {
      await openAccount(app)
      await app.apps.open.click()
      await expect(app.apps.door).toBeAttached()
      if (!(await app.apps.address.isVisible())) await app.apps.door.click()
      await app.apps.manual.click()
      await app.apps.name.fill('Gemini')
      await app.apps.redirect.fill('https://oauth-redirect.googleusercontent.com/r/x')
      await app.apps.submit.click()
      await expect(app.apps.secret).toBeVisible()
    },
  },
  accountConsent: { path: '/', go: (app) => asking(app) },
  // 名字很长，又是跳到这台设备上的程序
  accountConsentHere: { path: '/', go: (app) => asking(app, 'An assistant with a rather long name', 'http://localhost:53682/callback') },
  accountConsentSignIn: {
    path: '/',
    go: async (app) => {
      const pseudo = new URL(app.page.url()).searchParams.has('pseudo')
      await app.page.goto(`/account.html?client_id=x${pseudo ? '&pseudo' : ''}`)
      await expect(app.consent.page).toHaveAttribute('data-state', 'signIn')
      await app.consent.email.fill('yui@example.com')
      await app.consent.password.fill('not the password')
      await app.consent.submit.click()
      await expect(app.consent.status).toHaveAttribute('data-state', 'wrong')
    },
  },
  accountTwoNotes: { path: '/', go: twoNotes },
  accountPeople: {
    path: '/',
    go: async (app) => {
      await openAccount(app)
      await app.account.people.click()
      await app.account.invite.click()
      await expect(app.account.inviteRow('new')).toBeVisible()
    },
  },
  // 登录没有了：导航里的入口，和设置里写的
  accountExpired: {
    path: '/',
    go: async (app) => {
      const alerted = app.account.expired.or(app.settings.alerted)
      if (await alerted.isVisible()) return
      await openAccount(app)
      await app.page.context().clearCookies()
      await app.start()
      await expect(alerted).toBeVisible()
    },
  },
  accountAgain: {
    path: '/',
    go: async (app) => {
      await app.settings.go('account')
      if (await app.account.notice.isVisible()) return
      await app.settings.dismiss()
      await openAccount(app)
      await app.page.context().clearCookies()
      await app.start()
      await app.settings.go('account')
      await expect(app.account.notice).toBeVisible()
    },
  },
  accountOffline: {
    path: '/',
    go: async (app) => {
      await app.settings.go('account')
      if (!(await app.account.sync.isVisible())) {
        await app.settings.dismiss()
        await openAccount(app)
        await app.page.context().route('**/api/**', (route) => route.abort())
        await app.start('/favorites')
        await app.favorites.menu('Select')
        await app.favorites.items.first().click()
        await app.favorites.pick.remove.click()
        await app.start()
        await app.settings.go('account')
      }
      await expect(app.account.sync).toContainText(/\d/)
    },
  },
  accountWrong: {
    path: '/',
    go: async (app) => {
      await app.settings.go('account')
      await app.account.signIn.click()
      await app.account.submit.click()
      await expect(app.account.status).toHaveAttribute('data-state', 'emailRequired')
    },
  },
  // 长地址多带了路径，在本机报错。联网的步骤在 e2e/servers 里查
  accountServer: {
    path: '/',
    go: async (app) => {
      await app.settings.go('account')
      await app.server.open.click()
      await app.server.choice('custom').click()
      await app.server.address.fill('https://a-rather-long-name-for-one-single-server.and-another-part.example.com:8443/api')
      await app.server.save.click()
      await expect(app.server.status).toHaveAttribute('data-state', 'more')
    },
  },
  accountForgot: {
    path: '/',
    go: async (app) => {
      await app.settings.go('account')
      await app.account.signIn.click()
      await app.account.forgot.click()
      await expect(app.account.code).toBeVisible()
    },
  },
  accountJoin: {
    path: '/',
    go: async (app) => {
      await app.page.goto(await serverLink('invite'))
      await expect(app.account.emailInput).toBeVisible()
    },
  },
  settingsLook: {
    path: '/',
    go: async (app) => {
      await app.settings.go('look')
      if (await app.settings.page.isVisible()) await app.settings.colors.click()
    },
  },
  pwaInstall: {
    path: '/',
    go: async (app) => {
      await app.settings.open.click()
      await app.pwa.fromSettings()
      await expect(app.pwa.howToButton.or(app.pwa.guideSteps)).toBeVisible()
      if (await app.pwa.howToButton.isVisible()) await app.pwa.howToButton.click()
      await expect(app.pwa.guideSteps).toBeVisible()
      await app.pwa.guideSteps.scrollIntoViewIfNeeded()
    },
  },
  accountOut: { path: '/', go: (app) => app.settings.go('account') },
  keys: { path: '/', go: (app) => app.settings.go('keys') },
  diagnostics: { path: '/', go: (app) => app.settings.go('diagnostics') },
  models: { path: '/', go: (app) => app.settings.go('models') },
  modelPick: {
    path: '/',
    go: async (app) => {
      await new FakeServices().listen(app.page.context())
      await app.settings.go('models')
      await app.settings.model('text').click()
      await expect(app.settings.modelCount).toBeVisible()
      // 第二次来时已经换过了
      await app.settings.modelSearch.fill('writer 2')
      await app.settings.modelOption('maker/writer-2').click()
    },
  },
  keyWrong: {
    path: '/',
    go: async (app) => {
      await addKey(app, 'sk-or-v1-wrong')
      await expect(app.settings.keyStatus).toHaveAttribute('data-state', 'unknown')
    },
  },
  keyOn: {
    path: '/',
    go: async (app) => {
      await addKey(app, GOOD.openrouter)
      await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')
    },
  },
  usage: { path: '/', go: openUsage },
  usageTokens: {
    path: '/',
    go: async (app) => {
      await openUsage(app)
      await app.usage.by('tokens').click()
      await app.usage.toggle.click()
      await expect(app.usage.table).toBeVisible()
    },
  },
  usageStored: {
    path: '/',
    go: async (app) => {
      await openUsage(app)
      await app.usage.tidy.click()
      await expect(app.usage.rows).toHaveCount(5)
    },
  },
  usageEmpty: { path: '/', go: (app) => app.settings.go('usage') },
  usageFree: {
    path: '/',
    go: async (app) => {
      await app.usage.pretend({ free: true })
      await app.settings.go('usage')
      await expect(app.usage.empty).toHaveAttribute('data-state', 'free')
    },
  },
  removeBook: {
    path: '/',
    go: async (app) => {
      await app.usage.pretend()
      await app.shelf.menu('yume', 'Remove')
      await expect(app.removing.dialog).toBeVisible()
    },
  },
  speechAsk: {
    path: '/',
    go: async (app) => {
      await speaking(app)
      await app.reader.toggleSound()
      await expect(app.speech.ask).toBeVisible()
      await expect(app.speech.ask).toContainText('0.54')
    },
  },
  speechPanel: {
    path: '/',
    go: async (app) => {
      await speaking(app)
      await app.reader.openSound()
      await expect(app.reader.sound.pickVoice).toBeVisible()
    },
  },
  speechVoices: {
    path: '/',
    go: async (app) => {
      await speaking(app)
      await app.reader.openSound()
      await app.reader.sound.pickVoice.click()
      await expect(app.speech.voice('Puck')).toBeVisible()
    },
  },
  speechChapter: {
    path: '/',
    go: async (app) => {
      await speaking(app)
      await app.reader.openAudioSettings()
      await app.reader.sound.chapter.click()
      await expect(app.prepare.sum).toContainText(/\d/)
    },
  },
  jobs: { path: '/', go: openJobs },
  readerActions: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.turnTo('c001-0003')
      await app.reader.word('c001-0003', 0).click()
      await expect(app.reader.actions).toBeInViewport({ ratio: 1 })
    },
  },
  reader: { path: '/read/yume', go: (app) => app.reader.openQuietly('c001-0003'), shot: true, fill: true },
  readerPlayer: { path: '/read/yume', go: (app) => app.reader.showBar() },
  // 点一句不朗读时，解释里的朗读按钮
  readerQuiet: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.tapTo('quiet')
      await app.reader.turnTo('c001-0003')
      if (!(await app.reader.analysis.isVisible())) await app.reader.word('c001-0003', 0).click()
      await expect(app.reader.listenOnce).toBeVisible()
    },
  },
  readerEnglish: {
    path: '/read/oz',
    go: async (app) => {
      // 解释会固定点按时的词位置。先排好正文，避免回退字体与书籍字体的字形高度差进入截图。
      await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
      await app.reader.sentence('c001-0002').evaluate(() => document.fonts.ready.then(() => undefined))
      await app.reader.openQuietly('c001-0002')
    },
    shot: true,
    fill: true,
  },
  // 换成平时不用的那一种：横屏滚动，竖屏翻页
  turned: { path: '/read/yume', go: (app) => app.reader.turnOver({ leavePlate: true }) },
  turnedPlate: { path: '/read/rasho', go: (app) => app.reader.turnOver() },
  turnedOpen: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.turnOver({ leavePlate: true })
      await app.reader.openQuietly('c001-0003')
    },
  },
  readerSettings: { path: '/read/yume', go: (app) => app.reader.openSettings() },
  readerColorSettings: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openSettings()
      await app.reader.settings.tab('color').click()
    },
  },
  readerAudioSettings: { path: '/read/yume', go: (app) => app.reader.openAudioSettings() },
  readerTapSettings: { path: '/read/yume', go: (app) => app.reader.openTapSettings() },
  readerLookupHome: { path: '/read/oz', go: (app) => app.reader.openLookUp() },
  tapMode: { path: '/read/yume', go: (app) => app.reader.openTapSettings() },
  readerWord: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openQuietly('c001-0003')
      await app.reader.pickWord('長い')
    },
  },
  readerStructure: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openQuietly('c001-0003')
      await app.reader.see('structure')
      await app.reader.structurePart('女は').click()
    },
  },
  readerGrammar: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openQuietly('c001-0003')
      await app.reader.see('grammar')
      await expect(app.reader.grammarItems.first()).toBeInViewport()
    },
  },
  readerNote: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openQuietly('c001-0003')
      await app.reader.see('note')
      await app.reader.noteEdit.click()
      await app.reader.note.fill('头发铺开的样子，很好看。')
    },
  },
  // 右边一栏排成一栏；上下分开时没有这个选择
  readerOneColumn: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openQuietly('c001-0003')
      if (await app.reader.columns(1).isVisible()) await app.reader.columns(1).click()
      await app.reader.pickWord('長い')
    },
  },
  selection: { path: '/read/yume', go: (app) => choose(app, 7, 7) },
  selectionMany: { path: '/read/yume', go: (app) => choose(app, 2, 12) },
  readerFind: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openFind()
      await app.reader.find.input.fill('女')
    },
  },
  sound: { path: '/read/yume', go: (app) => app.reader.openSound() },
  recording: { path: '/read/rasho', go: (app) => addRecording(app) },
  recordingOnly: {
    path: '/read/rasho',
    go: async (app) => {
      await addRecording(app)
      await app.recording.sound.setInputFiles(recording())
      await expect(app.recording.setup).toBeVisible()
    },
  },
  recordingOffer: { path: '/read/rasho', go: recordingOffer },
  recordingReminder: {
    path: '/read/rasho',
    go: async (app) => {
      await addRecording(app)
      await app.recording.sound.setInputFiles(recording())
      await app.recording.submit.click()
      await expect(app.recording.dialog).toBeHidden()
      await app.reader.toggleSound()
      await expect(app.toast).toContainText('LRC')
    },
  },
  recordingReady: { path: '/read/rasho', go: (app) => addRecording(app, partly()) },
  recordingWrong: { path: '/read/rasho', go: (app) => addRecording(app, wrong()) },
  alignRow: { path: '/read/rasho', go: onlySound },
  alignRunning: {
    path: '/read/rasho',
    go: async (app) => {
      await onlySound(app)
      await app.jobs.pretend([alignJob('running', { activity: { stage: 'recognize', waiting: 3, alignment: { heard: 50, pieces: 92, written: 0, chapters: 1 } } })])
      await expect(app.align.row).toHaveAttribute('data-state', 'running')
      await app.align.row.scrollIntoViewIfNeeded()
      await expect(app.align.row).toBeInViewport()
    },
  },
  alignMissing: {
    path: '/read/rasho',
    go: async (app) => {
      await onlySound(app)
      await app.align.row.click()
      await expect(app.align.goKey).toBeVisible()
    },
  },
  align: {
    path: '/read/rasho',
    go: async (app) => {
      await recordingOffer(app)
      await app.recording.submit.click()
      await expect(app.align.start).toBeEnabled()
    },
  },
  correction: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openAudioSettings()
      await app.reader.sound.correct.click()
    },
  },
  correctionPartly: {
    path: '/read/rasho',
    go: async (app) => {
      await addRecording(app, partly())
      await app.recording.submit.click()
      await app.reader.openAudioSettings()
      await app.reader.sound.correct.click()
    },
  },
  editSentence: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.seeDetails('c001-0002')
      await app.reader.menu('Edit')
    },
  },
  lookupSheetHome: {
    path: '/read/oz',
    go: async (app) => {
      await app.reader.openLookUp()
      await expect(app.lookup.input).toBeVisible()
      await expect(app.lookup.home).not.toContainText('名残')
    },
  },
  lookupSheet: {
    path: '/read/yume',
    go: async (app) => {
      await app.reader.openLookUp()
      await app.lookup.ask('瓜実顔')
    },
  },
  missing: { path: '/read/nope' },
  favoritesDetail: {
    path: '/favorites',
    go: async ({ favorites }) => {
      await favorites.open('瓜実顔')
      // 列表自动隐藏旗子，详情仍要提供独立的标记入口。
      await expect(favorites.detail.flag).toBeVisible()
      await expect(favorites.detail.flag).toHaveAttribute('aria-pressed', 'false')
    },
    shot: true,
  },
  favoritesSentence: { path: '/favorites', go: (app) => openFirst(app, 'sentence') },
  favoritesGrammar: { path: '/favorites', go: (app) => openFirst(app, 'grammar') },
  favoritesNote: {
    path: '/favorites',
    go: async (app) => {
      await app.favorites.open('判然')
      await app.favorites.detail.write.click()
      await expect(app.favorites.detail.input).toBeFocused()
    },
  },
  favorites: { path: '/favorites', shot: true, fill: true },
  favoritesReview: {
    path: '/favorites',
    go: async ({ favorites }) => {
      await favorites.conceal.click()
      for (const word of ['瓜実顔', '判然', '涙']) {
        const flag = favorites.reviewFlag(word)
        if ((await flag.getAttribute('aria-pressed')) !== 'true') await flag.click()
      }
      await favorites.focusReview.click()
      await expect(favorites.reviewCurrent).toContainText('瓜実顔')
    },
  },
  favoritesFilter: { path: '/favorites', go: (app) => app.favorites.filter.button.click() },
  favoritesSort: { path: '/favorites', go: (app) => ((app.page.viewportSize()?.width ?? 0) < 600 ? app.favorites.display : app.favorites.sort).click() },
  favoritesAll: { path: '/favorites', go: (app) => app.favorites.kind('all').click(), fill: true },
  favoritesColumns: {
    path: '/favorites',
    go: async (app) => {
      await app.favorites.columns((app.page.viewportSize()?.width ?? 0) < 600 ? 2 : 3)
      await app.favorites.kind('all').click()
    },
  },
  favoritesOne: { path: '/favorites', go: (app) => app.favorites.columns(1) },
  favoritesSearch: {
    path: '/favorites',
    go: async (app) => {
      await app.favorites.find('死')
      await expect(app.favorites.hint).toBeVisible()
    },
  },
  favoritesPick: {
    path: '/favorites',
    go: async (app) => {
      await app.favorites.menu('Select')
      await app.favorites.items.first().click()
    },
  },
  favoritesEmpty: {
    path: '/favorites',
    go: async (app) => {
      if (!(await app.favorites.empty.isVisible())) await app.favorites.samples('clearSamples')
    },
  },
  addFavorite: { path: '/favorites', go: (app) => app.favorites.add.click() },
  tags: { path: '/favorites', go: (app) => app.favorites.menu('Tags') },
  lookup: { path: '/lookup', shot: true, fill: true },
  lookupWord: {
    path: '/lookup',
    go: async (app) => {
      await app.lookup.ask('瓜実顔')
      // 重音等词表到了才有。没到就截图，标签里会少一截
      await expect(app.lookup.tags).toContainText('0·4')
    },
    shot: true,
    fill: true,
  },
  lookupPhrase: { path: '/lookup', go: (app) => app.lookup.openPreset('phrase') },
  lookupSentence: { path: '/lookup', go: (app) => app.lookup.openPreset('sentence') },
  lookupImage: { path: '/lookup', go: (app) => app.lookup.openPreset('image') },
  lookupError: { path: '/lookup', go: (app) => app.lookup.ask('蜻蛉') },
  // 接上 AI 以后：正在查、查好了、没有查到
  explainKey: { path: '/', go: (app) => openRain(app).then(() => app.reader.openQuietly('c002-0002')) },
  explainAsking: { path: '/', go: (app) => explaining(app, (services) => (services.thinking = 60_000)).then(() => expect(app.reader.explain.asking).toBeVisible()) },
  explainDone: { path: '/', go: (app) => explaining(app).then(() => expect(app.reader.translation).toContainText('译文')) },
  explainTrouble: { path: '/', go: (app) => explaining(app, (services) => (services.poor = true)).then(() => expect(app.reader.explain.trouble('credit')).toBeVisible()) },
  prepare: {
    path: '/',
    go: async (app) => {
      await connected(app)
      await openRain(app)
      await app.reader.contents.open.click()
      await app.reader.contents.prepare('c002').click()
      await app.prepare.quick('all').click()
      if ((await app.prepare.kind('speech').getAttribute('data-state')) !== 'on') await app.prepare.kind('speech').click()
      await expect(app.prepare.sum).toContainText(/\d/)
    },
  },
  lookupAsking: {
    path: '/',
    go: async (app) => {
      const services = await connected(app)
      services.thinking = 60_000
      await app.start('/lookup')
      await app.lookup.ask('夕立')
      await expect(app.lookup.root).toContainText('夕立')
    },
  },
  lookupCard: {
    path: '/',
    go: async (app) => {
      await connected(app)
      await app.start('/lookup')
      await app.lookup.ask('夕立')
      await expect(app.lookup.senses).toHaveCount(1)
      if (!(await app.lookup.answers.first().isVisible())) await app.lookup.suggestions.first().click()
      await expect(app.lookup.answers.first()).toHaveAttribute('data-state', 'done')
    },
  },
  lookupOwnImage: {
    path: '/',
    go: async (app) => {
      await connected(app)
      await app.start('/lookup')
      await app.lookup.selectImage(await picture(app))
      await expect(app.lookup.meaning).toContainText('今天休息')
    },
  },
  modelTrial: {
    path: '/',
    go: async (app) => {
      await connected(app)
      await app.settings.go('models')
      await app.settings.model('text').click()
      await app.settings.trialRun.click()
      await expect(app.settings.trial).toHaveAttribute('data-state', 'done')
    },
  },
}

/**
 * 中文译文用设备上有的宋体，见 theme/tokens.ts 的 proseFont。装没装思源宋体，行高差一两个像素，右栏整块错开。
 * 截图时一律用 Windows 自带的宋体，和 GitHub 的 Windows 机器一样，基准图才不随电脑变。
 */
const sameProseFont = () => {
  document.fonts.add(new FontFace('Source Han Serif SC', 'local("SimSun")', { weight: '100 900' }))
}

/** 首页默认收起的选择面板也要独立检查；色板由 settingsLook 覆盖。 */
async function settingsSheets(app: App, mode: 'light' | 'dark' | 'pseudo' | 'en') {
  if (!(await app.settings.phone.isVisible())) return
  for (const key of ['native', 'language', 'displayMode'] as const) {
    await app.settings[key].click()
    if (key === 'displayMode') await expect(app.settings.sheet).toBeVisible()
    else {
      await expect(app.settings[key]).toHaveAttribute('aria-expanded', 'true')
      await expect(app.settings.sheet).toHaveCount(0)
      await expect(app.settings.preview).toHaveCount(0)
    }
    await app.page.evaluate(() => document.fonts.ready)
    if (mode === 'light' || mode === 'dark') expect.soft(await axeProblems(app.page), key).toEqual([])
    expect.soft(await layoutProblems(app.page, { pseudo: mode === 'pseudo' }), key).toEqual([])
    if (key === 'displayMode') await app.settings.sheetClose.click()
    else await app.settings[key].click()
    await expect(app.settings[key]).toBeFocused()
  }
}

for (const [name, screen] of Object.entries(SCREENS))
  test(name, async ({ app, page }, info) => {
    // 要去服务器上做链接、注册，再重新打开几次
    if (name.startsWith('account')) test.slow()
    if (screen.shot && info.project.use.browserName === 'chromium') await page.addInitScript(sameProseFont)
    const open = async (query: string) => {
      await app.start(screen.path + query)
      await screen.go?.(app)
      await page.evaluate(() => document.fonts.ready)
      // 提示条过一会儿自己会走，不等它
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY))
    }
    await open('')
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      // 纸色只在开书时按应用明暗初始化。切换外观后重新开书，覆盖两套默认纸色。
      if (colorScheme === 'dark' && screen.path.startsWith('/read/') && (screen.shot || name === 'readerPlayer')) await open('')
      // 按需保存同一场景的多端对照图。测试凭据与邀请链接不进截图。
      const folder = process.env.YUIBOOK_REVIEW
      if (folder) {
        const mask = name === 'accountAppsNew' ? [app.apps.secret, app.apps.id] : name === 'accountPeople' ? [app.account.link] : []
        const device = info.project.name === 'screen-ipad-portrait' ? 'portrait' : info.project.name.replace('screen-', '')
        await page.screenshot({ path: pathOf(folder, device, `${name}-${colorScheme}.png`), scale: 'css', animations: 'disabled', mask, maskColor: '#959594' })
      }
      expect.soft(await axeProblems(page), `${colorScheme}：无障碍`).toEqual([])
      if (name === 'settings') await settingsSheets(app, colorScheme)
      if (screen.shot && info.project.use.browserName === 'chromium') await expect.soft(page).toHaveScreenshot(`${name}-${colorScheme}.png`)
    }
    expect.soft(await layoutProblems(page), '尺寸和排版').toEqual([])
    if (screen.fill) expect.soft(await emptySides(page), '两边空得太多').toBeLessThan(65)

    await open('?pseudo')
    expect.soft(await layoutProblems(page, { pseudo: true }), '假语言').toEqual([])
    if (name === 'settings') await settingsSheets(app, 'pseudo')
  })

test.describe('英语界面', () => {
  test.use({ locale: 'en-US' })
  for (const name of [
    'shelf',
    'shelfEmpty',
    'import',
    'importFile',
    'importPdf',
    'importPaste',
    'editBook',
    'lookupSheetHome',
    'lookupSheet',
    'settings',
    'settingsUpdates',
    'settingsLook',
    'pwaInstall',
    'models',
    'modelPick',
    'keyWrong',
    'usage',
    'usageTokens',
    'usageStored',
    'usageEmpty',
    'usageFree',
    'accountOut',
    'keys',
    'diagnostics',
    'removeBook',
    'speechAsk',
    'speechPanel',
    'speechVoices',
    'speechChapter',
    'jobs',
    'reader',
    'readerPlayer',
    'readerActions',
    'readerWord',
    'readerStructure',
    'readerGrammar',
    'readerNote',
    'readerOneColumn',
    'readerSettings',
    'readerTapSettings',
    'readerColorSettings',
    'readerAudioSettings',
    'readerLookupHome',
    'tapMode',
    'selection',
    'selectionMany',
    'favoritesDetail',
    'favoritesSentence',
    'favoritesGrammar',
    'favoritesNote',
    'lookup',
    'readerQuiet',
    'bookmarks',
    'bookmarksEmpty',
    'sound',
    'recordingOnly',
    'recordingOffer',
    'recordingReminder',
    'recordingWrong',
    'alignRunning',
    'alignMissing',
    'align',
    'favorites',
    'favoritesReview',
    'favoritesFilter',
    'favoritesSort',
    'favoritesAll',
    'favoritesColumns',
    'favoritesSearch',
    'favoritesPick',
    'addFavorite',
    'lookupWord',
    'lookupError',
    'explainKey',
    'explainAsking',
    'explainTrouble',
    'prepare',
    'lookupCard',
    'modelTrial',
    'accountApps',
    'accountAppsNew',
    'accountConsentHere',
    'accountTwoNotes',
  ] as const)
    test(name, async ({ app, page }) => {
      const screen = SCREENS[name]
      await app.start(screen?.path)
      await screen?.go?.(app)
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      expect(await layoutProblems(page)).toEqual([])
      if (name === 'settings') await settingsSheets(app, 'en')
    })
})

test('很长的书名和作者', async ({ app }) => {
  const title = 'むかしむかしあるところにおじいさんとおばあさんがいました、という話のとても長い題名。その一。'
  await app.start()
  await app.openImport.click()
  await app.importing.paste.click()
  await app.importing.title.fill(title)
  await app.importing.text.fill('雨が降っている。\n「傘はある？」と母が聞いた。')
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(app.reader.plateTitle).toHaveText(title)
  await app.reader.seeDetails('c001-0001', 0)
  expect.soft(await layoutProblems(app.page), '阅读').toEqual([])
  await app.start()
  await expect(app.shelf.root).toContainText(title)
  expect.soft(await layoutProblems(app.page), '书架').toEqual([])
})

test('竖屏三种新增详解的触控范围、文字和配色', async ({ app, page }) => {
  test.skip((page.viewportSize()?.width ?? 0) > (page.viewportSize()?.height ?? 0), '横屏使用固定右栏')
  test.slow()
  const reader = await app.openBook('yume')
  for (const mode of ['peek', 'card', 'inline'] as const) {
    await reader.showHeader()
    await reader.openTapSettings()
    await reader.settings.mode(mode).click()
    await reader.settings.close.click()
    await reader.openQuietly('c001-0003')
    await expect(reader.analysis).toHaveAttribute('data-mode', mode)
    await expect(reader.translation).toBeVisible()
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      expect.soft(await axeProblems(page), `${mode} ${colorScheme}`).toEqual([])
    }
    expect.soft(await layoutProblems(page, { pseudo: false }), mode).toEqual([])
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
  }
})
