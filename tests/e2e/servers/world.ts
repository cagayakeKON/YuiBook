import { type BrowserContext, test as base, expect } from '@playwright/test'
import { BOOKS, SYNC } from '../../fakes/hosts.ts'
import { EMAIL, Net, PASSWORDS, type Seen } from '../../fakes/net.ts'
import { fakeSound } from '../../fakes/sound.ts'
import { App } from '../pages/app.ts'
import { withoutTestId } from '../test.ts'

export { text } from '../pages/base.ts'
export { expect }

/** 传过去、拿过来要一点时间 */
export const SOON = { timeout: 25_000 }
interface World {
  net: Net
  app: App
  /** 另一台设备：什么都没有的浏览器 */
  another(sound?: 'real'): Promise<App>
}
export const test = base.extend<Omit<World, 'net'>, { net: Net }>({
  net: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright 要这样写
    async ({}, use) => {
      const net = await Net.open()
      await use(net)
      await net.close()
    },
    { scope: 'worker', timeout: 90_000 },
  ],
  another: async ({ browser, net, contextOptions }, use) => {
    net.reset()
    await accounts(net)
    const contexts: BrowserContext[] = []
    const errors: string[] = []
    await use(async (sound) => {
      const context = await browser.newContext({ ...contextOptions, baseURL: BOOKS, proxy: { server: net.proxy } })
      contexts.push(context)
      context.on('weberror', (e) => errors.push(e.error().message))
      if (sound !== 'real') await context.addInitScript(fakeSound)
      const app = new App(await context.newPage())
      await app.start()
      return app
    })
    for (const context of contexts) await context.close()
    expect(net.refused, '不能连测试代理以外的地址').toEqual([])
    expect(errors, '页面里不能有报错').toEqual([])
    isolated(net)
  },
  app: async ({ another }, use) => {
    const app = await another()
    await use(app)
    if (!app.page.isClosed()) expect(await withoutTestId(app.page), '能点的东西都要有 testid').toEqual([])
  },
})

/** 每个测试用自己的账号，在两台服务器上编号和邮箱都一样 */
let me = EMAIL
export const email = () => me
export async function accounts(net: Net) {
  me = `yui.${Math.random().toString(36).slice(2, 10)}@example.com`
  const [a, b] = [net.service(BOOKS), net.service(SYNC)]
  await Promise.all([a.join(me, PASSWORDS[BOOKS] as string), b.join(me, PASSWORDS[SYNC] as string)])
  b.rename(me, a.idOf(me))
}
/** 比较签名前的会话编号，避免签名经 URL 编码后漏掉。request 只表示申请兼容登录。 */
function sessions({ headers }: Seen) {
  const values = [...(headers.cookie ?? '').matchAll(/session_token=([^;.]+)/g)].map((m) => m[1] as string)
  const signed = headers['x-yuibook-session']
  if (typeof signed === 'string' && signed && signed !== 'request') values.push(signed.split('.')[0] as string)
  return values
}
export const authenticated = (seen: Seen) => sessions(seen).length > 0
export async function privateSession(app: App, net: Net) {
  const kept = await app.page.evaluate(() => JSON.stringify([location.href, { ...localStorage }]))
  expect(
    net.seen.flatMap(sessions).some((value) => kept.includes(value)),
    '地址和 localStorage 里不能有会话',
  ).toBe(false)
}
/** 每台服务器只收到自己的密码和自己发的登录 */
export function isolated(net: Net) {
  const owners = new Map<string, string>()
  for (const s of net.seen) {
    for (const token of sessions(s)) {
      expect(owners.get(token) ?? s.to, '两台服务器收到了同一个登录').toBe(s.to)
      owners.set(token, s.to)
    }
  }
  for (const s of net.seen) {
    const headers = JSON.stringify(s.headers)
    for (const [token, owner] of owners) {
      expect(s.path.includes(token), '请求地址里不能有会话').toBe(false)
      if (s.to !== owner) expect(headers.includes(token), '请求头里不能有另一台服务器的会话').toBe(false)
    }
    for (const [server, password] of Object.entries(PASSWORDS)) {
      if (s.to !== server) expect(s.body.includes(password), `${s.to} 收到了 ${server} 的密码`).toBe(false)
    }
    expect(s.path.includes('password%20of'), '地址里不能有密码').toBe(false)
  }
}

/** 设置的“账号”。换过服务器以后，页面重新打开时已经在这里 */
async function openAccount(app: App) {
  await expect(app.shelf.root.or(app.settings.root).first()).toBeVisible()
  if (!(await app.server.open.isVisible())) await app.settings.go('account')
}
export async function openServer(app: App) {
  await openAccount(app)
  await app.server.open.click()
  await expect(app.server.dialog).toBeVisible()
}
export async function fill(app: App, address: string) {
  // Windows 桌面版没有自己的网站可选，直接填地址
  if (await app.server.choice('custom').isVisible()) await app.server.choice('custom').click()
  await app.server.address.fill(address)
}
/** 没有登录时换成这一台。空的是恢复默认 */
export async function use(app: App, address: string) {
  await openServer(app)
  if (address) {
    await fill(app, address)
    await app.server.save.click()
  } else await app.server.reset.click()
}
export async function signIn(app: App, server: string, how?: 'keep' | 'separate') {
  await openAccount(app)
  await app.account.signIn.click()
  await expect(app.server.target).toContainText(new URL(server).host)
  await app.account.emailInput.fill(me)
  await app.account.password.fill(PASSWORDS[server] as string)
  await app.account.submit.click()
  if (how) {
    await expect(app.account.separate).toBeVisible()
    await (how === 'keep' ? app.account.submit : app.account.separate).click()
  }
  // 换了一套存储的，页面会重新打开，回到书架
  await expect(app.account.dialog).toHaveCount(0, SOON)
  await expect(async () => {
    await openAccount(app)
    await expect(app.account.email).toHaveAttribute('data-id', me, { timeout: 3000 })
  }).toPass(SOON)
}
/** 都传完了 */
export async function synced(app: App) {
  await openAccount(app)
  await expect(async () => {
    await app.account.syncNow.click()
    await expect(app.account.sync).toHaveAttribute('data-id', 'done', { timeout: 1500 })
  }).toPass(SOON)
}
