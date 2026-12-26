import { BOOKS, SYNC } from '../../fakes/hosts.ts'
import { file } from '../../files/rain.ts'
import { large } from '../../files/recording.ts'
import { addBook } from '../accounts.ts'
import type { App } from '../pages/app.ts'
import { expect, fill, openServer, SOON, signIn, synced, test, use } from './world.ts'

const HOME = new URL(BOOKS).host
const AWAY = new URL(SYNC).host
/** 填好、保存，走到“更换同步服务器？” */
async function leave(app: App, address: string) {
  await openServer(app)
  if (address) {
    await fill(app, address)
    await app.server.save.click()
  } else await app.server.reset.click()
  await expect(app.server.confirm).toBeVisible()
}
/** 换好了：页面重新打开，还在账号这一页，没有登录 */
async function arrived(app: App, address: string) {
  await expect(app.server.open).toContainText(address ? AWAY : HOME, SOON)
  await expect(app.account.signIn).toBeVisible()
}
const shelf = async (app: App) => {
  await app.settings.dismiss()
  await expect(app.shelf.root).toBeVisible()
}

test('从 A 换到 B 再换回来：同一个编号的两个账号各有各的书，访客的书一直在，两边都同步得到', async ({ app, another, net }) => {
  test.slow()
  const guest = await addBook(app, '訪問者の本')
  await signIn(app, BOOKS, 'separate')
  await shelf(app)
  await expect(app.shelf.book(guest)).toHaveCount(0)
  const onA = await addBook(app, '甲の本')
  await synced(app)

  await app.settings.dismiss()
  await leave(app, SYNC)
  await expect(app.server.from).toHaveText(HOME)
  await expect(app.server.to).toHaveText(AWAY)
  await expect(app.server.unsent).toHaveAttribute('data-id', '0')
  // 看清楚、确认以前，什么都没有换
  expect(net.to(SYNC).map((s) => `${s.method} ${s.path}`)).toEqual(['GET /api/server'])
  expect(net.to(BOOKS, '/api/sync/stream').some((s) => s.open)).toBe(true)
  await app.server.confirm.click()
  await arrived(app, SYNC)
  expect(net.to(BOOKS, '/api/sync/stream').filter((s) => s.open)).toEqual([])
  expect(net.to(BOOKS, '/api/auth/sign-out').map((s) => s.status)).toEqual([200])
  await shelf(app)
  await expect(app.shelf.book(guest)).toBeVisible()
  await expect(app.shelf.book(onA)).toHaveCount(0)

  // 从这里开始，A 不该再收到任何东西
  const before = net.to(BOOKS).length
  await signIn(app, SYNC, 'separate')
  await shelf(app)
  await expect(app.shelf.book(guest)).toHaveCount(0)
  await expect(app.shelf.book(onA)).toHaveCount(0)
  const onB = await addBook(app, '乙の本')
  // 另一台设备也选了 B：这边加的那边有，那边加的不用刷新这边就有
  const other = await another()
  await use(other, SYNC)
  await expect(other.server.dialog).toBeHidden(SOON)
  await other.settings.dismiss()
  await signIn(other, SYNC)
  await shelf(other)
  await expect(other.shelf.book(onB)).toBeVisible(SOON)
  const fromOther = await addBook(other, '乙の二冊目')
  expect(new Set([guest, onA, onB, fromOther]).size).toBe(4)
  await expect(app.shelf.book(fromOther)).toBeVisible(SOON)
  await app.openBook(fromOther)
  await expect(app.reader.sentence('c002-0001')).toBeVisible(SOON)
  await app.start()
  expect(net.to(SYNC, '/api/sync/stream').some((s) => s.open && s.headers.cookie)).toBe(true)
  expect(net.to(BOOKS).length).toBe(before)

  await synced(app)
  await app.settings.dismiss()
  await leave(app, '')
  await expect(app.server.to).toHaveText(HOME)
  await app.server.confirm.click()
  await arrived(app, '')
  await signIn(app, BOOKS)
  await shelf(app)
  await expect(app.shelf.book(onA)).toBeVisible()
  await expect(app.shelf.book(onB)).toHaveCount(0)
  await expect(app.shelf.book(guest)).toHaveCount(0)
  // 重新打开以后，还在 A 的这一套
  await app.reopen()
  await expect(app.shelf.book(onA)).toBeVisible()
})

test('原来的服务器连不上：先停下，说明以后只在本机断开；没传的留着，换回来接着传', async ({ app, net, another }) => {
  await signIn(app, BOOKS)
  await synced(app)
  await shelf(app)
  net.cut(BOOKS)
  const id = await addBook(app)
  await leave(app, SYNC)
  await expect(app.server.unsent).not.toHaveAttribute('data-id', '0')
  await app.server.confirm.click()
  await expect(app.server.retry).toBeVisible(SOON)
  // 停在这里取消，什么都没有变
  await app.server.cancel.click()
  await expect(app.server.dialog).toBeHidden()
  await expect(app.server.open).toContainText(HOME)
  await app.settings.dismiss()

  await leave(app, SYNC)
  await app.server.confirm.click()
  await expect(app.server.retry).toBeVisible(SOON)
  await app.server.confirm.click()
  await arrived(app, SYNC)
  expect(net.to(BOOKS, '/api/auth/sign-out').every((s) => s.status === 0)).toBe(true)
  // B 停了，也回得去。没有登录的不用确认
  net.cut(SYNC)
  await app.settings.dismiss()
  await use(app, '')
  await expect(app.server.dialog).toBeHidden()
  await expect(app.server.open).toContainText(HOME)
  await app.settings.dismiss()

  net.down.clear()
  await signIn(app, BOOKS)
  await shelf(app)
  await expect(app.shelf.book(id)).toBeVisible()
  const other = await another()
  await signIn(other, BOOKS)
  await shelf(other)
  await expect(other.shelf.book(id)).toBeVisible(SOON)
  expect(net.to(SYNC).every((s) => !s.headers.cookie && s.method === 'GET')).toBe(true)
})

test('另一个标签页还开着旧的：自己重新打开，换成新的，不再问旧的服务器', async ({ app, net }) => {
  await signIn(app, BOOKS)
  await synced(app)
  await app.settings.dismiss()
  const stale = await app.page.context().newPage()
  await stale.goto('/')
  await expect(stale.getByTestId('shelf-page').filter({ visible: true })).toBeVisible()
  await leave(app, SYNC)
  const reloaded = stale.waitForEvent('load')
  await app.server.confirm.click()
  await arrived(app, SYNC)
  await reloaded
  await expect(stale.getByTestId('shelf-page').filter({ visible: true })).toBeVisible()
  const before = net.to(BOOKS).length
  await stale.reload()
  await stale.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await stale.waitForTimeout(1000)
  expect(net.to(BOOKS).length).toBe(before)
})

test('录音传到一半换了服务器：停下来，不会接着传给新的；换回来以后传完', async ({ app, net }) => {
  await signIn(app, BOOKS)
  await shelf(app)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  net.stuck.add(`${BOOKS}/api/files/parts/`)
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles(large())
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
  await expect.poll(() => net.to(BOOKS, '/api/files/parts/').filter((s) => s.method === 'PUT' && s.open).length, SOON).toBeGreaterThan(0)
  await app.start()
  await leave(app, SYNC)
  // 正在传的不算交完：最后一次同步等不到，就说连不上
  await app.server.confirm.click()
  await expect(app.server.retry.or(app.account.signIn).first()).toBeVisible({ timeout: 30_000 })
  if (await app.server.retry.isVisible()) await app.server.confirm.click()
  await arrived(app, SYNC)
  await expect.poll(() => net.to(BOOKS, '/api/files/parts/').filter((s) => s.open).length).toBe(0)
  await signIn(app, SYNC)
  await synced(app)
  expect(net.to(SYNC, '/api/files/parts/')).toEqual([])
  expect(net.to(SYNC, '/api/files/save')).toEqual([])

  net.stuck.clear()
  const before = net.to(BOOKS, '/api/files/parts/').length
  await app.settings.dismiss()
  await leave(app, '')
  await app.server.confirm.click()
  await arrived(app, '')
  await signIn(app, BOOKS)
  await expect
    .poll(
      () =>
        net
          .to(BOOKS, '/api/files/parts/')
          .slice(before)
          .filter((s) => s.method === 'PUT' && s.status === 204).length,
      SOON,
    )
    .toBeGreaterThanOrEqual(3)
  await synced(app)
  expect(net.to(BOOKS, '/api/files/parts/').filter((s) => s.open)).toEqual([])
})
