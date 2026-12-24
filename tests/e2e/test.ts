import { test as base, expect, type Page } from '@playwright/test'
import { FakeServices, isService } from '../fakes/services.ts'
import { fakeSound } from '../fakes/sound.ts'
import { App } from './pages/app.ts'

/** 每个测试说自己从不同的地方来，服务器限制试密码的次数时才不会算在一起 */
export const elsewhere = () => ({ 'x-forwarded-for': `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join('.')}` })

export { text } from './pages/base.ts'
export { expect }

/** 看得见又能点的东西，没有 testid 就列出来 */
export const withoutTestId = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const CLICKABLE = 'button, a[href], input:not([type=hidden]), textarea, select, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], [role=slider], [role=radio], [role=checkbox], [role=combobox], [tabindex="0"]'
    const seen = (el: Element) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    }
    // 单选的圆圈在整行里面，点整行就行，testid 写在那一行上
    const named = (el: Element) => el.hasAttribute('data-testid') || el.closest('label[data-testid]') !== null
    const missing = [...document.querySelectorAll(CLICKABLE)].filter((el) => seen(el) && !named(el))
    // 鼠标放上去变成小手的，也算能点。只看最外面那一层
    const hands = [...document.body.querySelectorAll('*')].filter((el) => {
      const hand = (e: Element | null) => e !== null && getComputedStyle(e).cursor === 'pointer'
      return hand(el) && !hand(el.parentElement) && seen(el) && !named(el) && !el.querySelector('[data-testid]') && !el.closest('label')
    })
    return [...new Set([...missing, ...hands])].map((el) => (el.cloneNode(false) as Element).outerHTML.slice(0, 200))
  })

interface Fixtures {
  app: App
  /** 用到它的测试才有假的 AI 服务，别的测试连一次就算错 */
  services: FakeServices
}
/** 每个测试一个全新的浏览器环境：没有上次的数据，也不连外网 */
export const test = base.extend<Fixtures>({
  services: async ({ app, context }, use) => {
    const services = new FakeServices()
    // 后登记的先回答，所以要在 app 之后
    if (app) await services.listen(context)
    await use(services)
  },
  app: async ({ page, context, baseURL }, use) => {
    const outside: string[] = []
    const errors: string[] = []
    const home = new URL(baseURL ?? '').origin
    await context.route(
      (url) => /^(https?|wss?):$/.test(url.protocol) && url.origin !== home,
      (route) => {
        outside.push(route.request().url())
        return route.abort()
      },
    )
    page.on('pageerror', (e) => errors.push(e.message))
    // interactive-widget 是给安卓用的，Safari 不认识，会说一声然后跳过
    // 密钥不对时，浏览器自己会记一条，这是要测的
    // 服务器说不行（没登录、密码不对）时也是
    const app = new App(page)
    page.on('console', (m) => {
      const url = m.location().url
      // 主动断网后新遇到的字用系统字体。只放过字库分片的网络错误，图片、书和接口照常检查。
      if (app.offline && url.startsWith(`${home}/assets/`) && /\.woff2?$/.test(url) && m.text().startsWith('Failed to load resource')) return
      if (m.type() === 'error' && !isService(url) && !url.startsWith(`${home}/api/`) && !m.text().includes('"interactive-widget" not recognized')) errors.push(m.text())
    })
    await page.addInitScript(fakeSound)
    await context.setExtraHTTPHeaders(elsewhere())
    await use(app)
    if (!page.isClosed()) expect(await withoutTestId(page), '能点的东西都要有 testid').toEqual([])
    expect(outside, '不能连外网').toEqual([])
    expect(errors, '页面里不能有报错').toEqual([])
  },
})
