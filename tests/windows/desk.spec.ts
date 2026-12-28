import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopWork } from '@yuibook/shared/desktop'
import { ids } from '@yuibook/web/src/testids.ts'
import desktop from '../../packages/locales/zh-Hans/desktop.json' with { type: 'json' }
import { signIn, synced, use } from '../e2e/servers/world.ts'
import { SYNC } from '../fakes/hosts.ts'
import { rain } from '../files/rain.ts'
import { type Device, expect, people, SOON, test, text } from './world.ts'

/** 系统的窗口在测试里点不到，换成事先选好的回答，记下问过几次 */
const answering = ({ electron }: Device, paths: string[], saveTo = '') =>
  electron.evaluate(
    ({ dialog, shell }, { paths, saveTo }) => {
      const here = globalThis as unknown as { asked: number; offered: string; revealed: string[] }
      Object.assign(here, { asked: 0, offered: '', revealed: [] })
      Object.assign(dialog, {
        showOpenDialog: async () => {
          here.asked++
          return { canceled: !paths.length, filePaths: paths }
        },
        showSaveDialog: async (_: unknown, options: { defaultPath: string }) => {
          here.offered = options.defaultPath
          return { canceled: !saveTo, filePath: saveTo }
        },
      })
      Object.assign(shell, {
        openPath: async (path: string) => {
          here.revealed.push(path)
          return ''
        },
      })
    },
    { paths, saveTo },
  )
const told = ({ electron }: Device) => electron.evaluate(() => (({ asked, offered, revealed }) => ({ asked, offered, revealed }))(globalThis as unknown as { asked: number; offered: string; revealed: string[] }))
const menu = ({ electron }: Device, label: string) =>
  electron.evaluate(
    ({ Menu }, label) =>
      Menu.getApplicationMenu()
        ?.items.flatMap((m) => m.submenu?.items ?? [])
        .find((m) => m.label === label)
        ?.click(),
    label,
  )
const work = ({ page }: Device, next: Partial<DesktopWork>) => page.evaluate((next) => (window as unknown as { yuibookDesktop: { work(w: unknown): Promise<void> } }).yuibookDesktop.work({ active: 0, done: 0, total: 0, failed: 0, paused: 0, title: '', ...next }), next)

test('Ctrl+O 和菜单打开系统的选择窗；正在打字、输入法选词和弹窗开着时让开；从资源管理器拖进来的一个一个问', async ({ open }, info) => {
  const device = await open({ offline: true })
  const { app, page } = device
  mkdirSync(info.outputPath('拖 进来'), { recursive: true })
  const [epub, story] = [join(info.outputPath('拖 进来'), '雨の本.epub'), join(info.outputPath('拖 进来'), 'Harbor.txt')]
  writeFileSync(epub, rain())
  writeFileSync(story, 'The keeper counted the ships before the lamp was lit again.\n'.repeat(30))
  await answering(device, [epub])
  await page.keyboard.press('Control+o')
  await expect(app.importing.title).toHaveValue('雨の本', SOON)
  // 已经有一扇窗开着，再按不会又问
  await page.keyboard.press('Control+o')
  await app.importing.title.focus()
  await page.keyboard.press('Control+o')
  expect((await told(device)).asked).toBe(1)
  await app.importing.cancel.click()
  await expect(app.importing.dialog).toBeHidden()
  await app.nav.lookup.click()
  await app.lookup.input.focus()
  await page.keyboard.press('Control+o')
  await page.evaluate(() => {
    const at = document.activeElement as HTMLElement
    at.blur()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true, cancelable: true, isComposing: true }))
  })
  expect((await told(device)).asked).toBe(1)
  await app.nav.shelf.click()
  await menu(device, desktop.menu.import)
  await expect(app.importing.title).toHaveValue('雨の本', SOON)
  expect((await told(device)).asked).toBe(2)
  await app.importing.cancel.click()
  await expect(app.importing.dialog).toBeHidden()

  // 和真的拖一样，带着文件的路径
  const cdp = await page.context().newCDPSession(page)
  const data = { items: [], files: [epub, story], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 300, data })
  await expect(app.importing.title).toHaveValue('雨の本', SOON)
  await app.importing.cancel.click()
  await expect(app.importing.title).toHaveValue('Harbor', SOON)
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await page.keyboard.press('Control+f')
  await expect(app.reader.find.input).toBeFocused()
})

test('存文件时问存在哪里，名字里不能用的字符换掉；取消了什么也不写', async ({ open }, info) => {
  const device = await open({ offline: true })
  const at = info.outputPath('歌词 – 完.lrc')
  const save = (name: string, words: string) => device.page.evaluate((input) => (window as unknown as { yuibookDesktop: { fileSave(i: unknown): Promise<boolean> } }).yuibookDesktop.fileSave(input), { name, text: words })
  await answering(device, [], at)
  expect(await save('..\\..\\a/b:c?.lrc', '[00:01.00]雨')).toBe(true)
  expect(readFileSync(at, 'utf8')).toBe('[00:01.00]雨')
  const { offered } = await told(device)
  expect(offered.endsWith('\\.._.._a_b_c_.lrc')).toBe(true)
  await answering(device, [])
  writeFileSync(at, 'kept')
  expect(await save('x.lrc', 'y')).toBe(false)
  expect(readFileSync(at, 'utf8')).toBe('kept')
})

test('做完了在窗口外面说一声，点了打开任务表；关掉就不说，换了账号以后点上一个人的没有反应', async ({ open, net }) => {
  await people(net)
  const device = await open()
  const { app, electron } = device
  const watch = (focused: boolean) =>
    electron.evaluate(({ BrowserWindow, Notification }, focused) => {
      const here = globalThis as unknown as { notes: { title: string; body: string; it: Electron.Notification }[]; bars: [number, string][] }
      here.notes = []
      here.bars = []
      Notification.prototype.show = function (this: Electron.Notification) {
        here.notes.push({ title: this.title, body: this.body, it: this })
      }
      const [window] = BrowserWindow.getAllWindows()
      Object.assign(window as object, { isFocused: () => focused, setProgressBar: (value: number, options: { mode: string }) => here.bars.push([value, options.mode]) })
    }, focused)
  const notes = () => electron.evaluate(() => (globalThis as unknown as { notes: { title: string; body: string }[] }).notes.map(({ title, body }) => ({ title, body })))
  const bars = () => electron.evaluate(() => (globalThis as unknown as { bars: [number, string][] }).bars)
  const click = () => electron.evaluate(() => (globalThis as unknown as { notes: { it: Electron.Notification }[] }).notes[0]?.it.emit('click'))
  await watch(false)
  await work(device, { active: 1, done: 50, total: 100 })
  await work(device, { title: '夢十夜' })
  expect(await notes()).toEqual([{ title: desktop.notify.done, body: '夢十夜' }])
  expect(await bars()).toEqual([
    [0.5, 'normal'],
    [-1, 'none'],
  ])
  await click()
  await expect(app.jobs.dialog).toBeVisible()
  await app.jobs.close.click()
  // 有停下的说另一句，任务栏变红；人正看着窗口时不说
  await work(device, { active: 1 })
  await work(device, { failed: 1, title: '羅生門' })
  expect((await notes())[1]).toEqual({ title: desktop.notify.attention, body: '羅生門' })
  expect((await bars()).at(-1)).toEqual([1, 'error'])
  await watch(true)
  await work(device, { active: 1 })
  await work(device, {})
  expect(await notes()).toEqual([])

  await watch(false)
  await app.settings.go('look')
  await device.page.getByTestId(ids.windows.notifications).click()
  await work(device, { active: 1 })
  await work(device, {})
  expect(await notes()).toEqual([])
  await device.page.getByTestId(ids.windows.notifications).click()
  await work(device, { active: 1 })
  await work(device, { title: '访客的书' })
  expect(await notes()).toHaveLength(1)
  await app.settings.dismiss()
  await use(app, SYNC)
  await expect(app.server.dialog).toBeHidden(SOON)
  await signIn(app, SYNC)
  await click()
  await device.page.waitForTimeout(500)
  await expect(app.jobs.dialog).toBeHidden()
  // 系统不给发通知时，什么也不会坏
  await electron.evaluate(({ Notification }) => Object.assign(Notification, { isSupported: () => false }))
  await work(device, { active: 1 })
  await work(device, {})
})

test('播放时不让电脑睡，停了就放开；不拦着屏幕关掉', async ({ open }) => {
  const device = await open({ offline: true })
  await device.electron.evaluate(({ powerSaveBlocker }) => {
    const here = globalThis as unknown as { held: string[] }
    here.held = []
    Object.assign(powerSaveBlocker, { start: (type: string) => here.held.push(type), stop: () => here.held.pop() })
  })
  const held = () => device.electron.evaluate(() => (globalThis as unknown as { held: string[] }).held)
  const reader = await device.app.openBook('yume')
  expect(await held()).toEqual([])
  await reader.toggleSound()
  await expect.poll(held).toEqual(['prevent-app-suspension'])
  await reader.toggleSound()
  await expect.poll(held).toEqual([])
})

test('缓存能换地方、能清空：只在自己的文件夹里动，旁边的文件和书都不碰；换不过去时留在原处', async ({ open }, info) => {
  const device = await open({ offline: true })
  const { app, page } = device
  const shelf = await app.shelf.books.count()
  const other = info.outputPath('别的 文件')
  mkdirSync(other, { recursive: true })
  writeFileSync(join(other, '照片.jpg'), 'mine')
  const mine = join(other, 'YuiBook Cache')
  const row = page.getByTestId(ids.windows.cache)
  const button = (id: string) => page.getByTestId(id)
  await answering(device, [other])
  await app.settings.go('stored')
  await expect(row).toContainText(join(device.data, 'cache'))
  await expect(button(ids.windows.cacheReset)).toHaveCount(0)
  await button(ids.windows.cacheMove).click()
  await expect(row).toContainText(mine)
  writeFileSync(join(mine, 'left.part'), Buffer.alloc(3_000_000))
  await button(ids.windows.cacheReveal).click()
  await expect.poll(async () => (await told(device)).revealed).toEqual([mine])
  await button(ids.windows.cacheClear).click()
  await expect(app.toast).toBeVisible()
  expect(existsSync(join(mine, 'left.part'))).toBe(false)
  expect(readFileSync(join(other, '照片.jpg'), 'utf8')).toBe('mine')
  // 选到一个放不了的地方
  const blocked = join(other, '不是文件夹')
  mkdirSync(blocked)
  writeFileSync(join(blocked, 'YuiBook Cache'), 'a file, not a folder')
  await answering(device, [blocked])
  await button(ids.windows.cacheMove).click()
  await expect(app.toast).toContainText(text('settings', 'windows.cacheFailed'))
  await expect(row).toContainText(mine)
  await button(ids.windows.cacheReset).click()
  await expect(row).toContainText(join(device.data, 'cache'))
  await app.settings.dismiss()
  expect(await app.shelf.books.count()).toBe(shelf)
  await device.quit()
  const again = await open({ offline: true, data: device.data })
  expect(await again.app.shelf.books.count()).toBe(shelf)
})

test('还没有选服务器时，点登录先去填地址；没有“这个网站自己的服务器”可选', async ({ open, net }) => {
  const { app } = await open()
  await app.settings.go('account')
  await expect(app.get(ids.windows.sync)).toBeVisible()
  await app.account.signIn.click()
  await expect(app.server.target).toHaveAttribute('data-id', 'none')
  // 填好了直接点登录也不发出去，先去选
  await app.account.emailInput.fill('someone@yui.test')
  await app.account.password.fill('not sent anywhere')
  await app.account.submit.click()
  await expect(app.account.dialog).toBeHidden()
  await expect(app.server.address).toBeVisible()
  await expect(app.server.choice('here')).toHaveCount(0)
  expect(net.seen).toEqual([])
})

test('登录换新：在这台改密码以后旧的登录作废，新的马上存好，强行结束后重开还登录着', async ({ open, net }) => {
  await people(net)
  for (const header of [false, true]) {
    net.noCookies = header
    net.seen = []
    const first = await open()
    await use(first.app, SYNC)
    await expect(first.app.server.dialog).toBeHidden(SOON)
    await signIn(first.app, SYNC)
    await synced(first.app)
    await first.app.account.change.click()
    // 两次用不同的密码，第二轮从第一轮改过的开始
    const { PASSWORDS } = await import('../fakes/net.ts')
    await first.app.account.now.fill(PASSWORDS[SYNC] as string)
    const next = `renewed for ${header ? 'header' : 'cookie'}`
    await first.app.account.password.fill(next)
    await first.app.account.submit.click()
    await expect(first.app.account.dialog).toHaveCount(0, SOON)
    PASSWORDS[SYNC] = next
    await synced(first.app)
    await first.page.waitForTimeout(600)
    await first.kill()
    const again = await open({ data: first.data })
    await again.app.settings.go('account')
    await expect(again.app.account.email).toBeVisible(SOON)
    await synced(again.app)
    await expect(again.app.account.notice).toHaveCount(0)
    await again.kill()
  }
})
