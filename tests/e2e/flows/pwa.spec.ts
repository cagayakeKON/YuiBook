import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join as pathJoin } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ids } from '@yuibook/web/src/testids.ts'
import { someone } from '../../fakes/links.ts'
import { fakeSound } from '../../fakes/sound.ts'
import { file } from '../../files/rain.ts'
import { another, join, keep, PASSWORD, signIn } from '../accounts.ts'
import { App } from '../pages/app.ts'
import { elsewhere, expect, test, text } from '../test.ts'

const WEB_DIST = fileURLToPath(new URL('../../../apps/web/dist', import.meta.url))
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.zip': 'application/zip',
  '.mp3': 'audio/mpeg',
}
const SPA_ROUTE = /^\/(?:|favorites|lookup|settings|read\/[^/.]+)$/

/** 收藏默认看单词。按笔记找到对应的句子，再打开详情核对笔记全文。 */
async function expectSentenceNote(app: App, note: string, timeout = 15_000) {
  const f = app.favorites
  await f.kind('sentence').click()
  await f.find(note)
  await expect(f.items).toHaveCount(1, { timeout })
  await f.open((await f.items.getAttribute('data-id')) ?? '')
  await app.lookup.studyTab('notes').click()
  await expect(f.detail.note).toHaveText(note)
}

test.describe('PWA 清单、路由隔离与离线冷启动', () => {
  test('清单、图标、/settings 入口可用，授权页不挂载清单', async ({ app, page, request }) => {
    const manifestReply = await request.get('/manifest.webmanifest')
    expect(manifestReply.status()).toBe(200)
    expect(manifestReply.headers()['content-type']).toContain('application/manifest+json')
    const manifest = (await manifestReply.json()) as {
      id: string
      start_url: string
      scope: string
      display: string
      icons: { src: string; sizes: string; purpose: string }[]
    }
    expect(manifest).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone' })
    expect(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.purpose === 'any')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable')).toBe(true)
    for (const url of [...manifest.icons.map((i) => i.src), '/icons/apple-touch-icon.png']) {
      const iconReply = await request.get(url)
      expect(iconReply.status(), url).toBe(200)
      expect(iconReply.headers()['content-type'], url).toContain('image/png')
    }

    await app.start('/')
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
    await app.start('/settings')
    await expect(app.settings.root).toBeVisible()

    await page.goto('/account.html?client_id=x')
    await expect(app.consent.page).toBeVisible()
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)
  })

  test('联网准备一次后支持断网冷启动、阅读与收藏笔记、缓存排除私有响应、未知路径不回退书架，联网恢复同步', async ({ app, browser, browserName, context, page }) => {
    test.skip(browserName !== 'chromium', 'Service Worker 离线冷启动在 Chromium 中验证')
    test.slow()

    const me = someone()
    await app.start('/')
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true)

    await app.settings.open.click()
    await app.pwa.fromSettings()
    await expect(app.pwa.offlineStatus).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await app.settings.dismiss()

    await join(app, me)
    await expect(app.account.dialog).toHaveCount(0)
    await expect(app.toast).toContainText(me)
    await app.openBook('yume')
    await app.reader.seeDetails('c001-0001', 0)
    await expect(app.reader.translation).toContainText('梦')

    // 断网后完整冷启动已知路由并继续阅读、记笔记与收藏。
    await app.goOffline()
    for (const path of ['/', '/favorites', '/lookup', '/settings', '/read/yume']) {
      await app.start(path)
    }
    await app.reader.seeDetails('c001-0002', 0)
    await expect(app.reader.translation).not.toBeEmpty()
    await app.reader.saveSentence.click()
    await app.reader.menu('Note')
    await app.reader.note.fill('离线笔记测试')
    await app.reader.note.blur()
    await expect(app.reader.sentence('c001-0002')).toHaveAttribute('data-noted', 'true')

    // 再次冷启动确认离线修改留在本机（等本地库落盘后再冷启动）。
    await app.reopen()
    await app.start('/favorites')
    await expectSentenceNote(app, '离线笔记测试')

    // 未知路由与缺失资源断网时不得返回缓存的书架页面（在独立标签页核对，避免污染主测试页错误监听）。
    const probePage = await context.newPage()
    try {
      const unknownFailed = await probePage
        .goto('/unknown-route-not-in-app')
        .then(() => false)
        .catch(() => true)
      expect(unknownFailed).toBe(true)
      const missingAssetFailed = await probePage
        .goto('/assets/missing-e2e-chunk.js')
        .then(() => false)
        .catch(() => true)
      expect(missingAssetFailed).toBe(true)
    } finally {
      await probePage.close()
    }

    // 回到正常路由检查 Service Worker 缓存不含接口、授权页、邀请链接或第三方响应。
    await app.start('/')
    const cachedUrls = await page.evaluate(async () => {
      const names = await caches.keys()
      const entries: string[] = []
      for (const name of names) {
        const cache = await caches.open(name)
        for (const req of await cache.keys()) entries.push(req.url)
      }
      return entries
    })
    expect(cachedUrls.length).toBeGreaterThan(0)
    for (const url of cachedUrls) {
      expect(url).not.toMatch(/\/api\/|\/mcp|\/\.well-known|\/account\.html|\/link|openrouter|deepgram/)
    }

    // 恢复联网后原账号同步继续，新设备登录可见离线收藏和笔记。
    app.offline = false
    await context.setOffline(false)
    await app.settings.go('account')
    await app.account.syncNow.click()
    await expect(app.account.sync).toHaveAttribute('data-id', 'done', { timeout: 15_000 })
    await app.settings.dismiss()

    const other = await another(browser)
    try {
      await signIn(other, me)
      await expect(other.account.email).toHaveAttribute('data-id', me, { timeout: 15_000 })
      await other.start('/favorites')
      await expectSentenceNote(other, '离线笔记测试')
    } finally {
      await other.page.context().close()
    }
  })

  test('访客断网修改留在本机，首次离线导入缺少词典或组件时保留草稿且不误报文件损坏', async ({ app, browserName, page }) => {
    test.skip(browserName !== 'chromium', 'Service Worker 离线测试在 Chromium 中验证')
    await app.start('/')
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true)

    await app.goOffline()
    await app.openBook('yume')
    await app.reader.seeDetails('c001-0001', 0)
    await app.reader.saveSentence.click()
    await app.reader.menu('Note')
    await app.reader.note.fill('访客本机笔记')
    await app.reader.note.blur()
    await expect(app.reader.sentence('c001-0001')).toHaveAttribute('data-noted', 'true')
    await app.reopen()
    await app.start('/favorites')
    await expectSentenceNote(app, '访客本机笔记')

    await app.start('/')
    await app.openImport.click()
    await app.importing.paste.click()
    await app.importing.title.fill('离线书稿')
    await app.importing.text.fill('雨が降っている。')
    await app.importing.submit.click()

    await expect(app.importing.status).toHaveAttribute('data-state', 'error')
    await expect(app.importing.status).not.toHaveText(text('import', 'problem.broken'))
    await expect(app.importing.title).toHaveValue('离线书稿')
    await expect(app.importing.text).toHaveValue('雨が降っている。')
  })

  test('离线准备因存储空间不足失败时保留在线使用且允许重试', async ({ app, browserName, context }) => {
    test.skip(browserName !== 'chromium', 'Service Worker 空间不足测试在 Chromium 中验证')
    let simulateQuotaError = true
    await context.route('**/sw.js', async (route) => {
      if (simulateQuotaError) {
        return route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          headers: { 'cache-control': 'no-cache' },
          body: `self.addEventListener('install', (e) => e.waitUntil(Promise.reject(new DOMException('Quota exceeded', 'QuotaExceededError'))));`,
        })
      }
      return route.continue()
    })

    await app.start('/')
    await expect(app.shelf.root).toBeVisible()
    await app.settings.open.click()
    await app.pwa.fromSettings()
    await expect(app.pwa.offlineStatus).toHaveAttribute('data-state', 'failed', { timeout: 10_000 })
    await expect(app.pwa.offlineRetry).toBeVisible()

    simulateQuotaError = false
    await app.pwa.offlineRetry.click()
    await expect(app.pwa.offlineStatus).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  })

  test('多窗口新版本静默准备，不强制刷新或打断阅读中的窗口，全部旧窗口关闭后下次打开生效', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'Service Worker 更新测试在 Chromium 中验证')
    test.slow()

    let serveVersion = 1
    let servedV2 = false
    const server = createServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0] || '/'
      if (urlPath === '/sw.js' || urlPath === '/yuibook-update.json') {
        const raw = readFileSync(pathJoin(WEB_DIST, 'sw.js'), 'utf8')
        const build = 'e2e-v' + serveVersion
        const body = serveVersion === 1 ? raw : raw.replace(/"version":"[^"]+"/, '"version":"' + build + '"')
        if (urlPath === '/yuibook-update.json') {
          const marker = JSON.parse(readFileSync(pathJoin(WEB_DIST, 'yuibook-update.json'), 'utf8'))
          if (serveVersion > 1) Object.assign(marker, { webBuildId: build, webVersion: '9.0.' + serveVersion, swSha256: createHash('sha256').update(body).digest('hex') })
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          res.end(JSON.stringify(marker))
          return
        }
        if (serveVersion === 2) servedV2 = true
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache' })
        res.end(body)
        return
      }
      const rel = SPA_ROUTE.test(urlPath) ? 'index.html' : urlPath.replace(/^\/+/, '')
      const full = pathJoin(WEB_DIST, rel)
      if (!existsSync(full)) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      const ext = extname(full)
      res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' })
      res.end(readFileSync(full))
    })
    // 避开 Chromium 禁用端口（如 6665-6669、10080），在安全高端口区间分配独立本地端口。
    let port = 0
    for (let candidate = 15281; candidate < 15380; candidate++) {
      const bound = await new Promise<boolean>((resolve) => {
        server.once('error', () => resolve(false))
        server.listen(candidate, '127.0.0.1', () => resolve(true))
      })
      if (bound) {
        port = (server.address() as AddressInfo).port
        break
      }
    }
    expect(port).toBeGreaterThan(0)
    const origin = `http://127.0.0.1:${port}`
    const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } })
    await ctx.addInitScript(fakeSound)
    const first = await ctx.newPage()
    const firstApp = new App(first)
    try {
      await firstApp.start('/')
      await expect.poll(() => first.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true)
      const oldCoreCaches = await first.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('yuibook-static-core-')))
      expect(oldCoreCaches.length).toBe(1)
      await firstApp.openBook('yume')
      await first.evaluate(() => {
        ;(window as unknown as { __stayAlive?: string }).__stayAlive = 'reader-v1'
      })

      const second = await ctx.newPage()
      await second.goto('/settings')
      serveVersion = 2
      const [nextWorker] = await Promise.all([
        ctx.waitForEvent('serviceworker', (worker) => worker.url() === origin + '/sw.js'),
        second.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration('/')
          await reg?.update()
        }),
      ])
      expect(servedV2).toBe(true)

      // 阅读中的第一个窗口保持原实例与原书，不被强制刷新或接管。
      await expect(firstApp.reader.root).toHaveAttribute('data-id', 'yume')
      expect(await first.evaluate(() => (window as unknown as { __stayAlive?: string }).__stayAlive)).toBe('reader-v1')
      await expect(first.getByTestId(ids.pwa.updateDialog)).toHaveCount(0)
      await second.getByTestId(ids.pwa.updateDialog).getByTestId(ids.pwa.later).click({ timeout: 20000 })
      await new App(second).pwa.fromSettings()
      await expect(second.getByTestId(ids.pwa.updateNotice)).toBeVisible({ timeout: 15_000 })
      const hasWaiting = await second.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/'))?.waiting))
      expect(hasWaiting).toBe(true)

      // 关闭全部旧窗口后重新打开，新版本自动生效并清理旧核心缓存。
      await second.close()
      await first.close()
      // close() 返回时浏览器可能还在释放旧页面。先从新 Worker 观察自动激活，
      // 否则立刻导航会给旧 Worker 增加一个受控窗口，让新版一直等下去。
      await expect.poll(() => nextWorker.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('yuibook-static-core-'))), { timeout: 15_000 }).toEqual(['yuibook-static-core-e2e-v2'])
      const fresh = await ctx.newPage()
      try {
        await fresh.goto('/settings')
        await expect
          .poll(
            () =>
              fresh.evaluate(async () => {
                const reg = await navigator.serviceWorker.getRegistration('/')
                const cores = (await caches.keys()).filter((name) => name.startsWith('yuibook-static-core-'))
                return { waiting: Boolean(reg?.waiting), cores }
              }),
            { timeout: 15_000 },
          )
          .toEqual({ waiting: false, cores: ['yuibook-static-core-e2e-v2'] })
        const freshApp = new App(fresh)
        await freshApp.pwa.fromSettings()
        await expect(fresh.getByTestId(ids.pwa.updateNotice)).toHaveCount(0)
        await expect(fresh.getByTestId(ids.pwa.updatePanel)).toHaveCount(0)
        await freshApp.settings.back.click()
        await freshApp.settings.back.click()
        await freshApp.settings.section('updates').click()
        const reading = await ctx.newPage()
        const reader = new App(reading)
        await reader.start('/')
        await reader.openBook('yume')
        await expect(reader.reader.root).toHaveAttribute('data-id', 'yume')
        await fresh.bringToFront()
        serveVersion = 3
        const panel = fresh.getByTestId(ids.pwa.updatePanel)
        await panel.getByTestId(ids.pwa.check).click()
        await expect(panel).toContainText('9.0.3', { timeout: 20000 })
        await expect(fresh.getByTestId(ids.pwa.updateDialog)).toHaveCount(0)
        await expect(reading.getByTestId(ids.pwa.updateDialog)).toHaveCount(0)
        await reading.evaluate(() => {
          const editor = document.createElement('textarea')
          document.body.append(editor)
          editor.id = 'draft'
          editor.value = 'unsaved'
          editor.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await panel.getByTestId(ids.pwa.apply).click()
        await expect(panel.locator('[data-state="blocked"]')).toBeVisible({ timeout: 15000 })
        await expect(reading.locator('#draft')).toHaveValue('unsaved')
        await reading.evaluate(() => document.getElementById('draft')?.remove())
        let loads = 0
        let readerLoads = 0
        fresh.on('load', () => loads++)
        reading.on('load', () => readerLoads++)
        await panel.getByTestId(ids.pwa.apply).click()
        await expect.poll(() => [loads, readerLoads], { timeout: 25000 }).toEqual([1, 1])
        await expect(reader.reader.root).toHaveAttribute('data-id', 'yume')
        await expect(fresh.getByTestId(ids.pwa.updatePanel)).toContainText('9.0.3')
        expect([loads, readerLoads]).toEqual([1, 1])
        // 宽屏读书时设置是一扇窗。就在这扇窗里点更新，不能把它自己当成没做完的编辑
        await reading.setViewportSize({ width: 1440, height: 900 })
        await reading.bringToFront()
        serveVersion = 4
        await reader.reader.openSound()
        await reader.reader.sound.setup.click()
        await reader.settings.section('updates').click()
        const inBook = reading.getByTestId(ids.pwa.updatePanel)
        await inBook.getByTestId(ids.pwa.check).click()
        await expect(inBook).toContainText('9.0.4', { timeout: 20000 })
        await expect(inBook.locator('[data-state="ready"]')).toBeVisible({ timeout: 20000 })
        await inBook.getByTestId(ids.pwa.apply).click()
        await expect.poll(() => readerLoads, { timeout: 25000 }).toBe(2)
        await expect(reader.reader.root).toHaveAttribute('data-id', 'yume')
        await reading.close()
      } finally {
        await fresh.close()
      }
    } finally {
      await ctx.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  test('桌面与手机安装入口支持取消后再次安装、appinstalled 隐藏、收起侧栏提示及仅快捷方式/内置浏览器回退', async ({ app, baseURL, browser, browserName, page }) => {
    test.skip(browserName !== 'chromium', '桌面与安卓 Chrome 安装事件和回退在 Chromium 中验证')
    test.slow()

    // 1. 手机窄屏：保持四项底栏，安装入口收进已存内容；支持取消与再次安装。
    await app.start('/')
    await expect(page.getByTestId(ids.app.tabs)).toBeVisible()
    await expect(page.getByTestId(ids.app.tabs).locator('button')).toHaveCount(4)
    await expect(page.getByTestId(ids.app.tabs).locator('[data-alert]')).toHaveCount(0)
    await expect(app.pwa.guideSteps).toHaveCount(0)

    await app.settings.open.click()
    await expect(app.settings.section('stored')).toBeVisible()
    await expect(app.pwa.settingsRow).toHaveCount(0)
    await app.pwa.fromSettings()
    await expect(app.pwa.guideSteps).toHaveAttribute('data-id', 'android-chrome')

    await page.evaluate(() => {
      window.dispatchEvent(
        Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => undefined,
          userChoice: Promise.resolve({ outcome: 'dismissed' as const }),
        }),
      )
    })
    await expect(app.pwa.installButton).toBeVisible()
    await app.pwa.installButton.click()
    await expect(app.pwa.installButton).toHaveCount(0)
    await expect(app.pwa.guideSteps).toBeVisible()

    await page.evaluate(() => {
      window.dispatchEvent(
        Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
          prompt: async () => undefined,
          userChoice: Promise.resolve({ outcome: 'accepted' as const }),
        }),
      )
    })
    await expect(app.pwa.installButton).toBeVisible()
    await app.pwa.installButton.click()
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    await expect(app.pwa.installButton).toHaveCount(0)
    await expect(app.pwa.offlineStatus).toBeVisible()

    // 2. 桌面宽屏：侧栏里没有安装邀请，展开和收窄都一样；从设置的“界面”看步骤，Esc 先收步骤，appinstalled 后隐藏。
    const desktopCtx = await browser.newContext({ baseURL, extraHTTPHeaders: elsewhere(), viewport: { width: 1440, height: 900 } })
    await desktopCtx.addInitScript(fakeSound)
    const desktopApp = new App(await desktopCtx.newPage())
    try {
      await desktopApp.start('/')
      // 收窄和导入。设置和其他三个栏目一样是链接。没有读过书，也没有任务
      const buttons = desktopApp.rail.getByRole('button')
      await expect(buttons).toHaveCount(2)
      await desktopApp.page.getByTestId(ids.app.slim).click()
      await expect(buttons).toHaveCount(2)

      await desktopApp.settings.open.click()
      await desktopApp.pwa.fromSettings()
      await desktopApp.pwa.howToButton.click()
      await expect(desktopApp.pwa.guideSteps).toBeVisible()
      await desktopApp.page.keyboard.press('Escape')
      await expect(desktopApp.pwa.guideSteps).toHaveCount(0)
      await expect(desktopApp.pwa.howToButton).toBeFocused()

      await desktopApp.page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
      await expect(desktopApp.pwa.howToButton).toHaveCount(0)
      await expect(desktopApp.pwa.offlineStatus).toBeVisible()
    } finally {
      await desktopCtx.close()
    }

    // 3. 仅快捷方式浏览器（Firefox UA）与内置浏览器（MicroMessenger UA）显示准确回退说明，不自动弹窗。
    const firefoxCtx = await browser.newContext({
      baseURL,
      extraHTTPHeaders: elsewhere(),
      viewport: { width: 1440, height: 900 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0',
    })
    await firefoxCtx.addInitScript(fakeSound)
    const firefoxApp = new App(await firefoxCtx.newPage())
    try {
      await firefoxApp.start('/')
      await expect(firefoxApp.pwa.guideSteps).toHaveCount(0)
      await firefoxApp.settings.open.click()
      await firefoxApp.pwa.fromSettings()
      await firefoxApp.pwa.howToButton.click()
      await expect(firefoxApp.pwa.guideSteps).toHaveAttribute('data-id', 'shortcut-only')
    } finally {
      await firefoxCtx.close()
    }

    const webviewCtx = await browser.newContext({
      baseURL,
      extraHTTPHeaders: elsewhere(),
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.50',
    })
    await webviewCtx.addInitScript(fakeSound)
    const webviewApp = new App(await webviewCtx.newPage())
    try {
      await webviewApp.start('/')
      await expect(webviewApp.pwa.guideSteps).toHaveCount(0)
      await webviewApp.settings.open.click()
      await webviewApp.pwa.fromSettings()
      await expect(webviewApp.pwa.guideSteps).toHaveAttribute('data-id', 'embedded')
    } finally {
      await webviewCtx.close()
    }
  })
})

test.describe('Safari 首次导入引导、账号合并与分开选择及主屏幕恢复', () => {
  test.beforeEach(async ({ page, browserName }) => {
    // 书架闲置后的安装提示会消耗同一次引导。只预置书架提示已出现，保留首次导入引导和全新的书库。
    if (browserName === 'webkit') await page.addInitScript(() => localStorage.setItem('yuibook.pwa.installHintSeen', '1'))
  })

  test('Safari 首次导入保留草稿并记住关闭，合并后在全新主屏幕应用中登录同一账号恢复书和笔记', async ({ app, baseURL, browser, browserName, page }) => {
    test.skip(browserName !== 'webkit', 'Safari 引导流程在 WebKit iPad 环境中验证')
    test.slow()

    const me = someone()
    await app.start('/')
    await app.openImport.click()
    await expect(app.pwa.importGuide).toBeVisible()
    await app.importing.paste.click()
    await app.importing.title.fill('Safari 草稿')
    await app.importing.text.fill('雨が降っている。')
    await app.pwa.importStepsToggle.click()
    await expect(app.pwa.guideSteps).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(app.pwa.guideSteps).toHaveCount(0)
    await expect(app.importing.title).toHaveValue('Safari 草稿')
    await app.pwa.importContinue.click()
    await expect(app.pwa.importGuide).toHaveCount(0)

    // 作为访客导入一本书、夹书签并写一条笔记。
    await app.importing.file.setInputFiles(file())
    await expect(app.importing.chapters).toBeVisible()
    await app.importing.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    await app.reader.bookmarks.toggle.click()
    await app.reader.seeDetails('c002-0002', 0)
    await app.reader.saveSentence.click()
    await app.reader.menu('Note')
    await app.reader.note.fill('Safari 笔记')
    await app.reader.note.blur()
    await expect(app.reader.sentence('c002-0002')).toHaveAttribute('data-noted', 'true')
    await app.reader.showHeader()
    await app.reader.back.click()

    // 自愿注册并确认合并归属说明后同步到账号。
    await join(app, me)
    await expect(app.account.dialog).toContainText('单独的访客副本')
    await expect(app.account.dialog).toContainText('不会同步')
    await keep(app)
    await app.settings.go('account')
    await expect(app.account.sync).toHaveAttribute('data-id', 'done', { timeout: 20_000 })
    await app.settings.dismiss()

    // 模拟全新主屏幕独立应用（仅有示例书、standalone 模式），隐藏安装邀请并显示登录提示。
    const standaloneContext = await browser.newContext({ baseURL, extraHTTPHeaders: elsewhere(), viewport: { width: 1180, height: 820 } })
    await standaloneContext.addInitScript(fakeSound)
    await standaloneContext.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    })
    const homeApp = new App(await standaloneContext.newPage())
    try {
      await homeApp.start('/')
      await expect(homeApp.pwa.standaloneHint).toBeVisible()
      await homeApp.settings.open.click()
      await homeApp.pwa.fromSettings()
      await expect(homeApp.pwa.offlineStatus).toBeVisible()
      await expect(homeApp.pwa.howToButton).toHaveCount(0)
      await homeApp.settings.dismiss()
      await homeApp.pwa.standaloneSignIn.click()
      await homeApp.account.emailInput.fill(me)
      await homeApp.account.password.fill(PASSWORD)
      await homeApp.account.submit.click()
      await expect(homeApp.account.dialog).toHaveCount(0)
      await expect(homeApp.shelf.root).toContainText('雨の本', { timeout: 20_000 })
      await homeApp.nav.favorites.click()
      await expectSentenceNote(homeApp, 'Safari 笔记', 20_000)
    } finally {
      await standaloneContext.close()
    }
  })

  test('Safari 访客选择分开保留时，原访客书籍与笔记留在 Safari 且不会同步到账号', async ({ app, browserName }) => {
    test.skip(browserName !== 'webkit', 'Safari 分开保留流程在 WebKit iPad 环境中验证')
    test.slow()

    const me = someone()
    await app.start('/')
    await app.openImport.click()
    await app.pwa.importContinue.click()
    await app.importing.file.setInputFiles(file())
    await expect(app.importing.chapters).toBeVisible()
    await app.importing.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    await app.reader.showHeader()
    await app.reader.back.click()

    await join(app, me)
    await expect(app.account.separate).toBeVisible()
    await app.account.separate.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.shelf.root).not.toContainText('雨の本')
  })
})
