import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addBook } from '../e2e/accounts.ts'
import type { App } from '../e2e/pages/app.ts'
import { authenticated, fill, privateSession, signIn, synced, use } from '../e2e/servers/world.ts'
import { BOOKS, EVIL, JUMPING, PLAIN, STRICT, SYNC } from '../fakes/hosts.ts'
import { expect, people, SOON, test } from './world.ts'

/** 选好服务器再登录 */
async function enter(app: App, server: string) {
  await use(app, server)
  await expect(app.server.dialog).toBeHidden(SOON)
  await signIn(app, server)
}
async function leave(app: App) {
  await app.account.leave.click()
  await app.account.submit.click()
  // 换回访客的那一套，页面重新打开，回到书架
  await expect(app.account.email).toHaveCount(0, SOON)
  await expect(app.shelf.root).toBeVisible()
}

test('没有服务器也能用；填上地址登录后和另一台设备同步，断网改的重新连上以后也过去', async ({ open, net }) => {
  await people(net)
  const one = await open()
  const id = await addBook(one.app, '雨の一')
  expect(net.seen).toEqual([])
  await use(one.app, SYNC)
  await expect(one.app.server.dialog).toBeHidden(SOON)
  await signIn(one.app, SYNC, 'keep')
  await synced(one.app)
  await one.app.settings.dismiss()

  const two = await open()
  await enter(two.app, SYNC)
  await two.app.settings.dismiss()
  await expect(two.app.shelf.book(id)).toBeVisible(SOON)

  net.cut(SYNC)
  const second = await addBook(two.app, '雨の二')
  net.down.clear()
  await synced(two.app)
  await expect(one.app.shelf.book(second)).toBeVisible(SOON)
})

test('不能用 Cookie 时改用请求头登录；会话只在主进程，强行结束后重开还登录着，退出以后清干净', async ({ open, net }) => {
  await people(net)
  net.noCookies = true
  const first = await open()
  await enter(first.app, SYNC)
  await synced(first.app)
  await privateSession(first.app, net)
  const tokens = [...new Set(net.to(SYNC).flatMap((s) => (typeof s.headers['x-yuibook-session'] === 'string' && s.headers['x-yuibook-session'] !== 'request' ? [s.headers['x-yuibook-session']] : [])))]
  expect(tokens.length).toBeGreaterThan(0)
  const saved = readFileSync(join(first.data, 'secrets.bin')).toString('latin1')
  for (const token of tokens) expect(saved).not.toContain(token.split('.')[0])
  await first.kill()

  net.seen = []
  const again = await open({ data: first.data })
  await expect.poll(() => net.to(SYNC, '/api/account').some((s) => s.status === 200 && authenticated(s)), SOON).toBe(true)
  await again.app.settings.go('account')
  await expect(again.app.account.email).toBeVisible()
  await leave(again.app)
  expect(net.to(SYNC, '/api/auth/sign-out').some((s) => s.method === 'POST' && s.status === 200)).toBe(true)
  net.seen = []
  await again.app.reopen()
  await again.app.settings.go('account')
  await expect(again.app.account.signIn).toBeVisible()
  expect(net.to(SYNC).filter(authenticated)).toEqual([])
})

test('两台服务器上同一个编号的账号各有各的书和密钥，换来换去不会混', async ({ open, net }) => {
  await people(net)
  const { app } = await open()
  await enter(app, BOOKS)
  await app.settings.dismiss()
  const id = await addBook(app, 'A の本')
  await synced(app)
  await leave(app)
  await enter(app, SYNC)
  await app.settings.dismiss()
  await expect(app.shelf.root).toBeVisible()
  await expect(app.shelf.book(id)).toHaveCount(0)
  await synced(app)
  await leave(app)
  await enter(app, BOOKS)
  await app.settings.dismiss()
  await expect(app.shelf.book(id)).toBeVisible(SOON)
})

test('不是 YuiBook、会跳走、不信任桌面版的地址都说得出原因，也不带任何登录', async ({ open, net }) => {
  await net.start(STRICT)
  const { app } = await open()
  await app.settings.go('account')
  await app.server.open.click()
  for (const [address, state] of [
    [PLAIN, 'foreign'],
    [JUMPING, 'redirect'],
    [STRICT, 'untrusted'],
  ] as const) {
    await fill(app, address)
    await app.server.test.click()
    await expect(app.server.status, address).toHaveAttribute('data-state', state)
  }
  net.cut(SYNC)
  await app.server.address.fill(SYNC)
  await app.server.test.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'unreachable')
  expect(net.to(EVIL)).toEqual([])
  for (const s of net.seen) expect([s.path, s.headers.cookie, s.headers.authorization, s.headers['x-yuibook-session']]).toEqual(['/api/server', undefined, undefined, undefined])
})
