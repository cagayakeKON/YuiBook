import { someone } from '../../fakes/links.ts'
import { join, PASSWORD } from '../accounts.ts'
import { CLAUDE, Outside } from '../outside.ts'
import type { App } from '../pages/app.ts'
import { text } from '../pages/base.ts'
import { expect, test } from '../test.ts'

test.describe.configure({ timeout: 60_000 })

/** 建一个账号，打开设置里的“连接的应用” */
async function openApps(app: App) {
  await app.start()
  await app.settings.go('account')
  await app.apps.open.click()
}
async function joined(app: App): Promise<string> {
  const me = someone()
  await app.start()
  await join(app, me)
  await expect(app.toast).toContainText(me)
  return me
}

test('打开总开关，同意以后 Claude 存的单词马上看得到；一起撤销，再断开', async ({ app, page }) => {
  const me = await joined(app)
  await openApps(app)
  await expect(app.apps.address).toHaveCount(0)
  await app.apps.door.click()
  await expect(app.apps.address).toHaveAttribute('data-id', /\/mcp$/)

  const claude = await Outside.register(page)
  await claude.listen(page)
  await page.goto(claude.address)
  await expect(app.consent.page).toHaveAttribute('data-state', 'ask')
  await expect(app.consent.who).toContainText('claude.ai')
  await expect(app.consent.who).toContainText(me)
  for (const [scope, state] of [
    ['records:read', 'free'],
    ['records:add', 'on'],
    ['records:edit', 'free'],
    ['text:read', 'free'],
  ] as const)
    await expect(app.consent.scope(scope)).toHaveAttribute('data-state', state)
  await app.consent.yes.click()
  await claude.finish(page)

  await app.start()
  expect(await claude.save('硝子戸', '石段')).toBe(200)
  await expect(app.toast).toContainText('Claude 存了 2 个单词', { timeout: 15_000 })
  await app.undo.click()
  await expect(app.favorites.items).toHaveCount(2)
  await expect(app.favorites.root).toContainText('Claude 存的')

  await openApps(app)
  await expect(app.apps.app('Claude')).toContainText('存了 2 个单词')
  await expect(app.apps.changes).toContainText('硝子戸')
  await app.apps.undo.click()
  await expect(app.apps.details).toContainText('石段')
  await app.apps.confirm.click()
  await expect(app.toast).toContainText('已撤销')
  await expect(app.apps.changes).toHaveCount(0)
  await app.apps.disconnect.click()
  await expect(app.apps.app('Claude')).toHaveCount(0)
  expect(await claude.save('水瓜')).toBe(401)
  await app.start('/favorites')
  await app.favorites.search.fill('硝子戸')
  await expect(app.favorites.items).toHaveCount(0, { timeout: 15_000 })
})
test('登录后直接看恢复范围和所选权限，拒绝不改变开关', async ({ app, page }) => {
  const me = await joined(app)
  const claude = await Outside.register(page)
  await claude.listen(page)
  await openApps(app)
  await app.apps.door.click()
  await expect(app.apps.address).toHaveCount(0)
  await page.context().clearCookies()

  await page.goto(claude.address)
  await expect(app.consent.page).toHaveAttribute('data-state', 'signIn')
  await app.consent.email.fill(me)
  await app.consent.password.fill('not the password')
  await app.consent.submit.click()
  await expect(app.consent.status).toHaveAttribute('data-state', 'wrong')
  await app.consent.password.fill(PASSWORD)
  await app.consent.submit.click()
  await expect(app.consent.restore).toBeVisible()
  await app.consent.scope('records:read').click()
  await app.consent.addOnly.click()
  await expect(app.consent.scope('records:read')).toHaveAttribute('data-state', 'free')
  await expect(app.consent.page).toHaveAttribute('data-state', 'ask')
  await app.consent.no.click()
  await page.waitForURL(`${CLAUDE}?error=access_denied*`)
  await openApps(app)
  await expect(app.apps.door).not.toBeChecked()
})
test('只申请读取时不预选，选择后一次开启并授权', async ({ app, page }) => {
  await joined(app)
  const appClient = await Outside.register(page)
  await appClient.listen(page)
  await openApps(app)
  await app.apps.door.click()
  await page.goto(`${appClient.address}&scope=records%3Aread`)
  await expect(app.consent.restore).toBeVisible()
  await expect(app.consent.yes).toBeDisabled()
  await expect(app.consent.addOnly).toHaveCount(0)
  await expect(app.consent.scope('records:add')).toHaveCount(0)
  await app.consent.scope('records:read').click()
  await app.consent.yes.click()
  await appClient.finish(page)
  await openApps(app)
  await expect(app.apps.door).toBeChecked()
  await expect(app.apps.app('Claude')).toContainText(text('apps', 'ask.read'))
})

test('服务器已经批准但回包丢失时只读回状态，不重复提交', async ({ app, page }) => {
  await joined(app)
  const client = await Outside.register(page)
  let count = 0
  await page.route('**/api/apps/answer', async (route) => {
    count++
    await route.fetch()
    await route.abort()
  })
  await page.goto(client.address)
  await app.consent.yes.click()
  await expect(app.consent.status).toHaveAttribute('data-state', 'approved')
  expect(count).toBe(1)
})
test('跳到自己电脑上的程序时提醒一句；不完整、不认识的，说清楚怎么办', async ({ app, page }) => {
  await joined(app)
  const code = await Outside.register(page, 'Claude Code', 'http://localhost:53682/callback')
  await page.goto(code.address)
  await expect(app.consent.local).toBeVisible()
  await app.consent.scope('records:add').click()
  await expect(app.consent.yes).toBeDisabled()
  await page.goto('/account.html')
  await expect(app.consent.status).toHaveAttribute('data-state', 'stale')
  await page.goto(`/api/auth/oauth2/authorize?${new URLSearchParams({ client_id: 'https://evil.example/app.json', response_type: 'code', redirect_uri: CLAUDE })}`)
  await expect(app.consent.status).toHaveAttribute('data-state', 'unknown')
})
test('手动登记：回调地址不对时说一声；做好了给编号和密钥，列表里写着还没有连上', async ({ app }) => {
  await joined(app)
  await openApps(app)
  await app.apps.door.click()
  await app.apps.manual.click()
  await app.apps.name.fill('我的 Gemini')
  await app.apps.redirect.fill('oauth-redirect')
  await app.apps.submit.click()
  await expect(app.apps.status).toContainText('https://')
  await app.apps.redirect.fill('https://oauth-redirect.googleusercontent.com/r/x')
  await app.apps.submit.click()
  await expect(app.apps.id).toBeVisible()
  await expect(app.apps.secret).toBeVisible()
  await app.apps.submit.click()
  await expect(app.apps.dialog).toHaveCount(0)
  await expect(app.apps.app('我的 Gemini')).toContainText(text('apps', 'app.waiting'))
})
