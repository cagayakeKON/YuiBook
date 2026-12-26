import { BOOKS, EVIL, FAR, JUMPING, PLAIN, SILENT, STRICT, SYNC, UNLISTED } from '../../fakes/hosts.ts'
import { expect, fill, openServer, SOON, signIn, test } from './world.ts'

const AWAY = new URL(SYNC).host

test('填错的当场说明，不联网；用不了的说得出原因；没有试成的不能保存，一直用原来的', async ({ app, net }) => {
  await Promise.all([net.start(STRICT), net.start(FAR)])
  await openServer(app)
  await expect(app.server.now).toHaveAttribute('data-id', 'here')
  await expect(app.server.now).toContainText('books.yui.test')
  await expect(app.server.reset).toHaveCount(0)
  for (const [address, state] of [
    ['', 'empty'],
    ['http://sync.yui.test', 'scheme'],
    ['ftp://sync.yui.test', 'scheme'],
    [`${SYNC}/api`, 'more'],
    [`${SYNC}?token=1`, 'more'],
    [`${SYNC}#code`, 'more'],
    ['https://me:secret@sync.yui.test', 'more'],
    [UNLISTED, 'blocked'],
  ] as const) {
    await fill(app, address)
    await expect(app.server.status, address).toHaveAttribute('data-state', 'idle')
    await app.server.save.click()
    await expect(app.server.status, address).toHaveAttribute('data-state', state)
    await expect(app.server.address).toHaveAttribute('aria-invalid', 'true')
  }
  // 打字、填错、没有开放的，都没有发出一个请求
  const others = () => net.seen.filter((s) => s.to !== BOOKS)
  expect(others()).toEqual([])

  for (const [address, state] of [
    [PLAIN, 'foreign'],
    [JUMPING, 'redirect'],
    [STRICT, 'untrusted'],
    [FAR, 'crossSite'],
  ] as const) {
    await fill(app, address)
    await app.server.test.click()
    await expect(app.server.status, address).toHaveAttribute('data-state', state)
    await app.server.save.click()
    await expect(app.server.status, address).toHaveAttribute('data-state', state)
  }
  net.cut(SYNC)
  await fill(app, SYNC)
  await app.server.test.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'unreachable')
  net.down.clear()
  expect(net.to(EVIL)).toEqual([])
  for (const s of others()) {
    expect(`${s.method} ${s.path}`).toBe('GET /api/server')
    expect([s.headers.cookie, s.headers.referer, s.headers.authorization, Object.keys(s.headers).filter((name) => name.startsWith('x-yuibook'))]).toEqual([undefined, undefined, undefined, []])
  }
  await expect(app.server.now).toHaveAttribute('data-id', 'here')
  await app.server.cancel.click()
  await expect(app.server.open).toContainText('books.yui.test')
  await app.reopen()
  await app.settings.go('account')
  await expect(app.server.open).toContainText('books.yui.test')
})

test('一直没有回应的会停下来；改了地址，还没回来的就不算；取消以后什么都没有变', async ({ app, net }) => {
  await openServer(app)
  await fill(app, SILENT)
  await app.server.test.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'checking')
  await expect(app.server.save).toHaveAttribute('aria-busy', 'true')
  await fill(app, SYNC)
  await expect(app.server.status).toHaveAttribute('data-state', 'idle')
  await expect.poll(() => net.to(SILENT).filter((s) => s.open).length).toBe(0)
  await app.server.test.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'good')
  await expect(app.server.now).toHaveAttribute('data-id', 'here')
  await fill(app, SILENT)
  await app.server.save.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'timeout', { timeout: 15_000 })
  await app.server.test.click()
  await expect(app.server.status).toHaveAttribute('data-state', 'checking')
  await app.server.cancel.click()
  await expect(app.server.dialog).toBeHidden()
  await expect(app.server.open).toContainText('books.yui.test')
})

test('只用键盘也能换；登录的地方看得到会发给谁；写法不同的同一个地址当作默认；退出、重开以后还记得', async ({ app, net }) => {
  await openServer(app)
  await app.server.choice('here').locator('input').press('ArrowDown')
  await expect(app.server.address).toBeVisible()
  await app.server.address.fill(`  ${SYNC.toUpperCase()}/ `)
  await app.server.address.press('Enter')
  await expect(app.server.dialog).toBeHidden(SOON)
  await expect(app.server.open).toContainText(AWAY)
  await app.reopen()
  await signIn(app, SYNC)
  await app.account.leave.click()
  await app.account.submit.click()
  await expect(app.account.email).toHaveCount(0, SOON)
  await expect(app.shelf.root).toBeVisible()
  await app.settings.go('account')
  await expect(app.server.open).toContainText(AWAY)
  await app.settings.dismiss()

  await openServer(app)
  await expect(app.server.now).toHaveAttribute('data-id', SYNC)
  await app.server.address.fill('https://books.yui.test:443/')
  await app.server.address.press('Enter')
  await expect(app.server.dialog).toBeHidden(SOON)
  await expect(app.server.open).toContainText('books.yui.test')
  expect(net.to(SYNC, '/api/auth/sign-in').flatMap((s) => (s.method === 'POST' ? [s.status] : []))).toEqual([200])
  expect(net.to(BOOKS, '/api/auth/sign-in')).toEqual([])
})

test('别的服务器发的链接说明白，不把代码发出去；换过去以后能用它注册', async ({ app, net }) => {
  const link = await net.service(SYNC).link('invite')
  const code = link.split('#')[1] ?? ''
  await app.settings.go('account')
  await app.account.haveCode.click()
  await app.account.code.fill(link)
  await app.account.submit.click()
  await expect(app.account.status).toContainText(AWAY)
  expect(net.seen.filter((s) => s.path.startsWith('/api/links'))).toEqual([])
  // 从这里直接去换，换好回到刚才的地方
  await app.server.fromLink.click()
  await fill(app, SYNC)
  await app.server.save.click()
  await expect(app.server.dialog).toBeHidden(SOON)
  await expect(app.account.dialog).toBeVisible()
  // 只有代码时，看不出是谁发的
  await app.account.code.fill(code)
  await app.account.submit.click()
  await expect(app.account.status).toContainText(AWAY)
  expect(net.seen.filter((s) => s.path.startsWith('/api/links'))).toEqual([])
  await app.account.code.fill(link)
  await app.account.submit.click()
  const me = `new.${Date.now()}@example.com`
  await app.account.emailInput.fill(me)
  await app.account.password.fill('a new password for the sync server')
  await app.account.submit.click()
  await expect(app.account.email).toHaveAttribute('data-id', me)
  expect(net.to(BOOKS).filter((s) => s.body.includes(code) || s.path.includes(code))).toEqual([])
  expect(net.to(SYNC, '/api/links/use').flatMap((s) => (s.method === 'POST' ? [s.status] : []))).toEqual([200])
})
