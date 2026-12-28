import { devices } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { someone } from '../../fakes/links.ts'
import { file } from '../../files/rain.ts'
import { addBook, another, join, keep, PASSWORD, signIn, two } from '../accounts.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

// 每条都开两台设备，各有各的数据，只有服务器是同一个
test.describe.configure({ timeout: 60_000 })

/** 两台都导入同一本书，确认阅读器打开的是地址栏里的那本书。 */
async function sameBook(app: App, other: App): Promise<string> {
  for (const on of [other, app]) {
    await on.openImport.click()
    await on.importing.file.setInputFiles(file())
    await on.importing.submit.click()
    // 第二台选文件期间，第一台的书可能已经同步过来。遇到重复提示时打开已有的，仍核对两端书号。
    if (on === app) {
      await expect(on.reader.root.or(on.importing.openExisting)).toBeVisible()
      if (await on.importing.openExisting.isVisible()) await on.importing.openExisting.click()
    }
    await expect(on.reader.root).toHaveAttribute('data-state', 'ready')
  }
  const path = new URL(app.page.url()).pathname
  expect(path).toBe(new URL(other.page.url()).pathname)
  const id = decodeURIComponent(path.split('/').at(-1) ?? '')
  await expect(app.reader.root).toHaveAttribute('data-id', id)
  await expect(other.reader.root).toHaveAttribute('data-id', id)
  return id
}
/** 设置里写着同步好了 */
async function synced(app: App) {
  await app.settings.go('account')
  await expect(app.account.sync).toHaveAttribute('data-id', 'done')
  await app.settings.dismiss()
}
async function unfavorite(app: App) {
  await app.favorites.menu('Select')
  await app.favorites.items.first().click()
  await app.favorites.pick.remove.click()
}

test('默认母语单独同步，切换一本书会刷新另一台正在看的解释', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  try {
    await other.settings.go('look')
    await app.settings.go('look')
    await app.settings.native.click()
    await app.settings.nativeOption('ja').click()
    await app.settings.dismiss()
    await expect(other.settings.native).toContainText('日本語', { timeout: 15_000 })
    await other.settings.dismiss()
    await other.shelf.menu('yume', 'Open')
    await other.reader.seeDetails('c001-0001', 0)
    await expect(other.reader.translation).toHaveText('我做了这样一个梦。')
    await app.shelf.menu('yume', 'Edit')
    await app.shelf.edit.explanation.click()
    await app.shelf.edit.explanationOption('en').click()
    await app.shelf.edit.save.click()
    await expect(other.reader.translation).toHaveText('I had a dream like this.', { timeout: 15_000 })
    await expect(other.reader.analysis).toHaveAttribute('data-id', 'c001-0001')
  } finally {
    await close()
  }
})
test('一台上删收藏，另一台不用动就跟着变；撤销也是', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  await app.start('/favorites')
  await other.start('/favorites')
  await app.favorites.items.first().waitFor()
  const count = await app.favorites.items.count()
  await expect(other.favorites.items).toHaveCount(count)
  await unfavorite(app)
  await expect(other.favorites.items).toHaveCount(count - 1, { timeout: 15_000 })
  await app.undo.click()
  await expect(other.favorites.items).toHaveCount(count, { timeout: 15_000 })
  await close()
})
test('没登录时的收藏带进账号，和另一台上的合在一起', async ({ app, browser }) => {
  const me = someone()
  const add = async (on: App, word: string) => {
    await on.favorites.add.click()
    await on.favorites.edit.text.fill(word)
    await on.favorites.edit.meaning.fill('意思')
    await on.favorites.edit.save.click()
    await expect(on.favorites.edit.dialog).toHaveCount(0)
    await expect(on.favorites.item(word)).toBeVisible()
    await on.nav.shelf.click()
  }
  await app.start('/favorites')
  await add(app, '硝子戸')
  await join(app, me)
  await keep(app)
  await expect(app.toast).toContainText(me)
  const other = await another(browser)
  await other.nav.favorites.click()
  await add(other, '石段')
  await signIn(other, me)
  await keep(other)
  await expect(other.account.email).toHaveAttribute('data-id', me)
  await other.settings.dismiss()
  for (const on of [app, other]) {
    await on.nav.favorites.click()
    for (const word of ['硝子戸', '石段']) {
      await on.favorites.find(word)
      await expect(on.favorites.items).toHaveCount(1, { timeout: 15_000 })
    }
  }
  await other.page.context().close()
})
test('正开着书，另一台读到了别处：底下说一声，点了才跳过去', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  await sameBook(app, other)
  await other.reader.goTo('c004')
  await expect(app.toast).toContainText('三　猫', { timeout: 25_000 })
  // 没有自己翻走
  await expect(app.reader.text).not.toHaveAttribute('data-id', 'c004')
  await app.undo.click()
  await expect(app.reader.text).toHaveAttribute('data-id', 'c004')
  await close()
})
test('重新打开应用，直接到另一台最后读的地方，不问', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await sameBook(app, other)
  await app.page.goto('about:blank')
  await other.reader.goTo('c004')
  await other.reader.showHeader()
  await other.reader.back.click()
  // 进度每十秒才交一次。等本机书架拿到这一章，再重开同一本书，避免反复重载中断同步。
  await app.start()
  await expect(app.shelf.openBook).toHaveAttribute('data-id', id)
  await expect(app.shelf.openBook).toContainText('三　猫', { timeout: 30_000 })
  await app.openBook(id)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(app.reader.text).toHaveAttribute('data-id', 'c004')
  await close()
})
test('没有网络时照常改，设置里写着有几处没传；连上以后自己传过去', async ({ app, browser, context }) => {
  const { other, close } = await two(app, browser)
  await synced(app)
  await context.route('**/api/**', (route) => route.abort())
  await app.start('/favorites')
  await app.favorites.items.first().waitFor()
  const count = await app.favorites.items.count()
  await unfavorite(app)
  await expect(app.problem).toHaveCount(0)
  await app.start('/')
  await app.settings.go('account')
  await expect(app.account.sync).toHaveAttribute('data-id', 'offline')
  await expect(app.account.sync).toContainText(/\d 处更改保存在本机/)
  await context.unroute('**/api/**')
  await app.account.syncNow.click()
  await expect(app.account.sync).toHaveAttribute('data-id', 'done')
  await expect(app.account.sync).toContainText('刚刚已同步')
  await other.start('/favorites')
  await expect(other.favorites.items).toHaveCount(count - 1, { timeout: 15_000 })
  await close()
})
test('两台没有连上时各写了一份笔记：两份都留着，选一份，另一台也跟着变', async ({ app, browser, context }) => {
  const { other, close } = await two(app, browser)
  await synced(app)
  const word = '瓜実顔'
  const open = async (on: App) => {
    await on.nav.favorites.click()
    await on.favorites.open(word)
  }
  /** 点了铅笔再写 */
  const write = async (on: App, words: string) => {
    await on.favorites.detail.write.click()
    await on.favorites.detail.input.fill(words)
  }
  await open(app)
  await open(other)
  await context.route('**/api/**', (route) => route.abort())
  await write(app, '先写的一份')
  await app.page.waitForTimeout(600)
  await write(other, '后写的一份')
  await other.page.waitForTimeout(600)
  for (const on of [app, other]) await on.start()
  await synced(other)
  await context.unroute('**/api/**')
  await synced(app)
  await open(app)
  await expect(app.lookup.twoNotes).toContainText('先写的一份', { timeout: 15_000 })
  await expect(app.lookup.twoNotes).toContainText('后写的一份')
  await app.lookup.useNote('early').click()
  await expect(app.favorites.detail.note).toHaveText('先写的一份')
  await app.undo.click()
  await expect(app.lookup.twoNotes).toBeVisible()
  await app.lookup.joinNotes.click()
  await expect(app.favorites.detail.note).toHaveText('先写的一份\n\n后写的一份')
  await open(other)
  await expect(other.favorites.detail.note).toHaveText('先写的一份\n\n后写的一份', { timeout: 15_000 })
  await close()
})
test('被另一台退出：不打断，导航里出现“要重新登录”；登录以后接着同步', async ({ app, browser }) => {
  const { me, other, close } = await two(app, browser)
  await app.settings.go('account')
  await app.account.remove.click()
  await expect(app.account.devices).toHaveCount(1)
  await other.page.setViewportSize({ width: 390, height: 844 })
  await expect(other.account.expired).toBeVisible({ timeout: 15_000 })
  await other.nav.favorites.click()
  await expect(other.nav.settings).toHaveAccessibleName(`${text('common', 'nav.settings')} · ${text('account', 'expired')}`)
  await other.nav.settings.click()
  await expect(other.settings.section('account')).toContainText(text('account', 'expired'))
  await other.nav.shelf.click()
  await other.account.expired.click()
  await expect(other.account.emailInput).toHaveValue(me)
  await other.account.password.fill(PASSWORD)
  await other.account.submit.click()
  await expect(other.account.expired).toHaveCount(0)
  await expect(other.nav.settings).toHaveAccessibleName(text('common', 'nav.settings'))
  await synced(other)
  await close()
})
test('另一台导入的书还没有传完：设置里说一声；用同一个文件导入，接着那边的进度和书名读', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  await expect(app.shelf.books.first()).toBeVisible()
  const samples = await app.shelf.books.count()
  await other.page.context().route('**/api/files/**', (route) => route.abort())
  await addBook(other)
  await other.shelf.books.last().waitFor()
  await app.settings.go('account')
  await expect(app.account.elsewhere).toContainText('1 本书', { timeout: 15_000 })
  await app.settings.dismiss()
  await expect(app.shelf.books).toHaveCount(samples)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.start()
  await expect(app.shelf.books).toHaveCount(samples + 1)
  await app.settings.go('account')
  await expect(app.account.elsewhere).toHaveCount(0)
  await close()
})
test('手动主题色在两台设备间同步，换书时保持固定，切回跟随当前书后另一台立即恢复本书配色', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  try {
    await other.start()
    await expect(other.shelf.openBook).toHaveAttribute('data-id', 'yume')
    await other.shelf.spine('rasho').click()
    await expect(other.shelf.openBook).toHaveAttribute('data-id', 'rasho')
    const rashoColor = await other.color()

    await app.settings.go('look')
    await app.settings.showPalette()
    await app.settings.themeColor('crimson').click()
    const crimsonColor = await app.color()
    await app.settings.dismiss()

    await expect.poll(other.color, { timeout: 15_000 }).toBe(crimsonColor)
    if (await other.shelf.expand.isVisible()) {
      // 手机上只露出相邻书籍，从完整书库选远处的一本。
      await other.shelf.expand.click()
      await other.shelf.openMenu('oz')
      await other.shelf.preview.click()
    } else await other.shelf.spine('oz').click()
    await expect(other.shelf.openBook).toHaveAttribute('data-id', 'oz')
    expect(await other.color()).toBe(crimsonColor)

    await app.settings.go('look')
    await app.settings.showPalette()
    await app.settings.themeColor('book').click()
    await app.settings.dismiss()

    await expect.poll(other.color, { timeout: 15_000 }).not.toBe(crimsonColor)
    expect(await other.color()).not.toBe(rashoColor)
  } finally {
    await close()
  }
})

test('详解方式断线后同步给同类设备，手机和平板独立，两项配色留在本机', async ({ app, browser, context }, info) => {
  test.slow()
  const { me, other, close } = await two(app, browser)
  const different = await another(browser, devices[info.project.name === 'phone' ? 'iPad (gen 7)' : 'Pixel 7'].userAgent)
  try {
    await signIn(different, me)
    await expect(different.account.email).toHaveAttribute('data-id', me)
    await different.settings.dismiss()
    for (const on of [app, other, different]) {
      await on.page.setViewportSize({ width: 390, height: 844 })
      await on.openBook('yume')
      await on.reader.openTapSettings()
      await expect(on.reader.settings.mode('split')).toHaveAttribute('aria-pressed', 'true')
    }
    await context.route('**/api/**', (route) => route.abort())
    const settings = app.reader.settings
    await settings.mode('card').click()
    await settings.tab('color').click()
    for (const key of [ids.reader.analysisPaper, ids.reader.dialogPaper]) await app.page.getByTestId(key).check()
    await expect(other.reader.settings.mode('split')).toHaveAttribute('aria-pressed', 'true')
    await context.unroute('**/api/**')
    await settings.close.click()
    await app.reader.back.click()
    await synced(app)
    await expect(other.reader.settings.mode('card')).toHaveAttribute('aria-pressed', 'true', { timeout: 15000 })
    await expect(different.reader.settings.mode('split')).toHaveAttribute('aria-pressed', 'true')
    await different.reader.settings.mode('inline').click()
    await different.reader.settings.close.click()
    await different.reader.back.click()
    await synced(different)
    await expect(other.reader.settings.mode('card')).toHaveAttribute('aria-pressed', 'true')
    await other.reader.settings.tab('color').click()
    for (const key of [ids.reader.analysisPaper, ids.reader.dialogPaper]) await expect(other.page.getByTestId(key)).not.toBeChecked()
  } finally {
    await close()
    await different.page.context().close()
  }
})
