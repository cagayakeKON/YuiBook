import type { Browser } from '@playwright/test'
import { serverLink, someone } from '../fakes/links.ts'
import { fakeSound } from '../fakes/sound.ts'
import { file, rain } from '../files/rain.ts'
import { App } from './pages/app.ts'
import { elsewhere, expect } from './test.ts'

/** 登录、注册、再开一台设备：账号和同步的测试都要用 */
export const PASSWORD = 'correct horse battery'

export async function addBook(app: App, title?: string) {
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(rain(title)))
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  // 刷新后书架可能先摊开示例书，按实际导入的书号定位。
  const id = await app.reader.root.getAttribute('data-id')
  if (!id) throw new Error('导入后缺少书号')
  await app.start()
  return id
}
/** 打开邀请链接，填好，点注册 */
export async function join(app: App, email: string, link?: string) {
  await app.page.goto(link ?? (await serverLink('invite')))
  await expect(app.account.dialog).toBeVisible()
  await app.account.emailInput.fill(email)
  await app.account.password.fill(PASSWORD)
  await app.account.submit.click()
}
export async function signIn(app: App, email: string, password = PASSWORD) {
  await app.settings.go('account')
  await app.account.signIn.click()
  await app.account.emailInput.fill(email)
  await app.account.password.fill(password)
  await app.account.submit.click()
}
/** 问放不放进去时，放进去 */
export async function keep(app: App) {
  await expect(app.account.separate).toBeVisible()
  await app.account.submit.click()
}
/** 一个账号，两台登录好的设备 */
export async function two(app: App, browser: Browser) {
  const me = someone()
  await app.start()
  await join(app, me)
  await expect(app.toast).toContainText(me)
  const other = await another(browser)
  await signIn(other, me)
  await expect(other.account.email).toHaveAttribute('data-id', me)
  await other.settings.dismiss()
  await expect(other.shelf.root).toBeVisible()
  return { me, other, close: () => other.page.context().close() }
}
/** 另一台设备：什么都没有的浏览器 */
export async function another(browser: Browser, userAgent?: string) {
  const context = await browser.newContext({ extraHTTPHeaders: elsewhere(), ...(userAgent && { userAgent }) })
  await context.addInitScript(fakeSound)
  const app = new App(await context.newPage())
  await app.start()
  return app
}
