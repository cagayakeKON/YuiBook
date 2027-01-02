import { expect, type Page, test } from '@playwright/test'
import { resources } from '@yuibook/locales'
import { ids, partOf } from '../../apps/web/src/testids.ts'

type Cases = typeof import('../../apps/web/src/testing/browser.tsx')
const run = (page: Page, name: keyof Cases) =>
  page.evaluate(
    async ({ url, name }) => {
      const cases: Cases = await import(url)
      return cases[name]()
    },
    { url: '/src/testing/browser.tsx', name },
  )

test.beforeEach(async ({ page }) => {
  await page.goto('/src/testing/browser.html')
})

test('后台线程异常，等待中的两项都能结束，关闭后不会再投递', async ({ page }) => {
  expect(await run(page, 'workerFailure')).toEqual(['worker.failed', 'worker.failed', 'worker.closed'])
})

test('本机录音通过 IndexedDB 往返，文件类型、字节和播放地址都可用', async ({ page }) => {
  expect(await run(page, 'roundTrip')).toEqual({ type: 'audio/mpeg', bytes: [0, 29, 255], readBack: [0, 29, 255], removed: true })
})

test('分三段下载录音，重开数据库后逐段核对并从第 451 秒播放', async ({ page, browserName }) => {
  const result = await run(page, 'downloadedRecording')
  expect(result).toMatchObject({ type: 'audio/wav', size: 8640044, time: 451 })
  if (browserName === 'chromium') expect(result).toMatchObject({ streamed: false })
})

test('对象地址被拒绝时先走本机分段，媒体后端仍不支持时才联网', async ({ page, browserName }) => {
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play
    const attempts: string[] = []
    Object.assign(window, { attempts })
    HTMLMediaElement.prototype.play = function () {
      attempts.push(this.src.startsWith('blob:') ? 'blob' : new URL(this.src).pathname)
      if (this.src.startsWith('blob:')) return Promise.reject(new DOMException('test', 'NotSupportedError'))
      return play.call(this)
    }
  })
  // Chromium 会发出可观察的范围请求。Linux WebKit 的媒体后端不保证向 Playwright 上报该响应。
  const response = (browserName === 'chromium' || process.platform === 'win32') && page.waitForResponse((res) => res.url().includes('/__yuibook_audio/') && res.status() === 206 && res.fromServiceWorker())
  if (browserName === 'chromium') await page.route('**/test.wav', (route) => route.abort())
  const result = (await run(page, 'downloadedRecording')) as Awaited<ReturnType<Cases['downloadedRecording']>>
  expect(result).toMatchObject({ time: 451, probe: { status: 206, range: 'bytes 0-3/8640044', cache: 'private, no-store', bytes: 'RIFF' } })
  const attempts = await page.evaluate(() => (window as Window & { attempts?: string[] }).attempts ?? [])
  const local = ['blob', expect.stringMatching(/^\/__yuibook_audio\//)]
  expect(attempts).toEqual(result.streamed ? [...local, '/test.wav'] : local)
  if (browserName === 'chromium') expect(result).toMatchObject({ streamed: false })
  if (response) expect((await response).headers()['cache-control']).toContain('no-store')
  // 即使拿到了临时地址，非媒体请求也不能读出录音或命中静态缓存。
  const access = await page.evaluate(async (path) => {
    if (!path) throw new Error('missing local audio URL')
    const reply = await fetch(path, { headers: { Range: 'bytes=0-3' } })
    return { status: reply.status, cached: !!(await caches.match(path)) }
  }, attempts[1])
  expect(access).toEqual({ status: 404, cached: false })
})

test('打开书时备好录音，之后每次播放只用走得通的那个地址', async ({ page, browserName }) => {
  const plays = (await run(page, 'replayedRecording')) as Awaited<ReturnType<Cases['replayedRecording']>>
  expect(
    plays.map(({ tried, at }) => ({ tried, at })),
    `${browserName} ${plays.map((p) => `${p.ms}ms`).join(' ')}`,
  ).toEqual([451, 451, 100].map((at) => ({ tried: 1, at })))
  test.info().annotations.push({ type: '点下去到出声', description: plays.map((p) => `${p.ms}ms`).join(' ') })
})

test('整份录音放不了时，从本机切小段放，接到下一段时间不倒退', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Windows 和 Linux 的 WebKit 用的不是苹果的播放器，不能代表 iPad')
  const result = (await run(page, 'piecedRecording')) as Awaited<ReturnType<Cases['piecedRecording']>>
  expect(result, JSON.stringify(result.ms)).toMatchObject({ streamed: false, ended: true })
  expect(result.back).toBeGreaterThanOrEqual(-0.05)
  expect(result.reached).toBeCloseTo(1500, 0)
  test.info().annotations.push({ type: '毫秒', description: JSON.stringify(result.ms) })
})

test('写入重试异步失败后保留对话框，再次成功才关闭', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  await run(page, 'mountAlert')
  const dialog = page.getByTestId(ids.app.critical)
  const retry = page.getByTestId(ids.app.criticalRetry)
  await retry.click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

for (const view of ['storedSummary', 'storedList'] as const) {
  test(`存储统计读取失败时原位重试，不把失败算作空数据（${view}）`, async ({ page }) => {
    await run(page, view)
    const notice = page.getByTestId(ids.settings.storedFailure)
    await expect(notice).toBeVisible()
    await expect(page.getByTestId(ids.settings.storedRow)).toHaveCount(0)
    const log = await run(page, 'log')
    expect(log).toContain('storage.read')
    expect(log).not.toContain('private path')
    await notice.getByTestId(ids.settings.storedRetry).click()
    await expect(notice).toBeHidden()
    if (view === 'storedSummary') await expect(page.getByTestId(ids.settings.usageTidy)).toBeVisible()
    else await expect(page.getByTestId(ids.settings.storedRow)).toHaveCount(2)
  })
}

test('存储内容清理失败，保留原行、显示提示、日志只包含安全错误码', async ({ page }) => {
  await run(page, 'storedRemove')
  await page.getByTestId(ids.settings.storedRemove).click()
  await page.getByTestId(ids.settings.storedSubmit).click()
  await expect(page.getByTestId(ids.app.toast)).toBeVisible()
  await expect(page.getByTestId(ids.settings.storedRow)).toHaveCount(1)
  const log = await run(page, 'log')
  expect(log).toContain('storage.cleanup')
  expect(log).not.toContain('private path')
})

test('用量订阅读取失败后可以重试，只有成功返回零条才显示空状态', async ({ page }) => {
  await run(page, 'mountUsage')
  const failure = page.getByTestId(ids.settings.storedFailure)
  await expect(failure).toBeVisible()
  await expect(page.getByTestId(ids.settings.usageEmpty)).toBeHidden()
  expect(await run(page, 'log')).toContain('storage.read')
  await failure.getByTestId(ids.settings.storedRetry).click()
  await expect(failure).toBeHidden()
  await expect(page.getByTestId(ids.settings.usageEmpty)).toHaveAttribute('data-state', 'empty')
})

test('用量保存失败时只显示一次 Snackbar，点重试仅写本机', async ({ page }) => {
  await run(page, 'mountUsageNotice')
  const toast = page.getByTestId(ids.app.toast)
  await expect(toast).toBeVisible()
  await expect(page.getByTestId(ids.app.critical)).toHaveCount(0)
  const again = toast.getByTestId(partOf.action(ids.app.toast))
  await expect(again).toBeVisible()
  await again.click()
  await expect.poll(() => run(page, 'log')).toContain('storage.saved')
  await expect(again).toBeHidden()
})

test('归属异常时错误页明确说明原因、保留重试和日志入口', async ({ page }) => {
  await run(page, 'mountSpaceIssue')
  await expect(page.getByTestId(ids.app.error)).toContainText('账号')
  await expect(page.getByTestId(ids.app.reload)).toBeVisible()
  await expect(page.getByTestId(ids.app.logCopy)).toBeVisible()
})
test('渲染失败只记一次，错误页复制的堆栈指向实际抛错的组件', async ({ page }) => {
  await run(page, 'mountRenderFailure')
  await expect(page.getByTestId(ids.app.error)).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.clip = value
        },
      },
    })
  })
  await page.getByTestId(ids.app.logCopy).click()
  await expect(page.locator('html')).toHaveAttribute('data-clip', /app\.render/)
  const result = (await page.locator('html').getAttribute('data-clip')) ?? ''
  expect(result).not.toMatch(/private render detail|https?:\/\/|127\.0\.0\.1/)
  expect(result.match(/CRITICAL/g)).toHaveLength(1)
  expect(result).toMatch(/CRITICAL .*app\.render ReferenceError .*src\/testing\/browser\.tsx:\d+:\d+/)
})
test('刷新云端用量失败后不会继续显示旧数字，恢复连接后重新显示', async ({ page }) => {
  let online = true
  await page.route('**/api/files/space', (route) => (online ? route.fulfill({ json: { used: 123_000_000, limit: 456_000_000 } }) : route.abort()))
  await run(page, 'mountCloud')
  const used = page.getByTestId(ids.account.cloudUsed)
  await expect(used).toContainText('123')
  online = false
  await run(page, 'refreshCloud')
  await expect(used).not.toContainText('123')
  await expect(used).toContainText(resources['zh-Hans'].account.cloud.offline)
  online = true
  await run(page, 'refreshCloud')
  await expect(used).toContainText('123')
})

test('操作失败排在撤销之后，保留页面文案且不会写入日志', async ({ page }) => {
  await run(page, 'mountQueuedFailure')
  const toast = page.getByTestId(ids.app.toast)
  await expect(toast).toContainText('保留撤销')
  await run(page, 'finishToast')
  await expect(toast).toContainText('这次操作没有完成', { timeout: 2000 })
  expect(await run(page, 'log')).not.toContain('这次操作没有完成')
})

test('分层处理云端空间读取失败，页面给出原因，日志只记一次', async ({ page }) => {
  await page.route('**/api/files/space', (route) => route.abort())
  await run(page, 'mountCloud')
  await expect(page.getByTestId(ids.account.cloudUsed)).toContainText(resources['zh-Hans'].account.cloud.offline)
  expect(JSON.parse(String(await run(page, 'log'))).events).toHaveLength(1)
})
test('分层处理插图读取失败，不产生未处理的拒绝', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await run(page, 'mountFailedImage')
  await expect.poll(() => run(page, 'log'), { timeout: 2000 }).toContain('reader.image')
  expect(errors).toEqual([])
  expect(await run(page, 'log')).not.toContain('private path')
})
test('分层处理清理失败，当前撤销提示结束后再说明失败', async ({ page }) => {
  await run(page, 'storedRemove')
  await page.getByTestId(ids.settings.storedRemove).click()
  await run(page, 'hideBehindUndo')
  await page.getByTestId(ids.settings.storedSubmit).click()
  const toast = page.getByTestId(ids.app.toast)
  await expect.poll(() => run(page, 'log')).toContain('storage.cleanup')
  await expect(toast).toContainText('先撤销', { timeout: 1000 })
  await run(page, 'finishToast')
  await expect(toast).toBeVisible()
  await expect(toast).not.toContainText('先撤销')
})

test('补存弹窗只去重同一异常，另一个任务空间不足仍需排队提示', async ({ page }) => {
  await run(page, 'mountAlert')
  await expect(page.getByTestId(ids.app.critical)).toBeVisible()
  expect(await run(page, 'twoQuotaFailures')).toEqual([
    ['storage.write', 'storage.paid'],
    ['storage.write', 'storage.paid', 'space'],
  ])
  expect(await run(page, 'log')).not.toContain('private path')
})

test('桌面设置保持横向比例，平板和矮窗口的两栏仍能独立使用', async ({ page }) => {
  await page.setViewportSize({ width: 2548, height: 1269 })
  await run(page, 'mountSettings')
  const sections = page.getByTestId(ids.settings.section)
  const size = () =>
    sections.first().evaluate((button) => {
      const dialog = button.closest('[role="dialog"]')
      const rail = button.closest('aside')
      if (!dialog || !rail) throw Error('设置未分栏')
      return { width: dialog.clientWidth, height: dialog.clientHeight, rail: rail.clientWidth }
    })
  const wide = await size()
  expect(wide.width / wide.height).toBeCloseTo(1.5, 1)
  expect(wide.rail / wide.width).toBeCloseTo(0.26, 2)
  await sections.and(page.locator('[data-id="updates"]')).click()
  await expect(page.getByTestId(ids.pwa.updatePanel)).toBeInViewport()
  expect(await size()).toEqual(wide)
  await page.setViewportSize({ width: 1440, height: 900 })
  const desktop = await size()
  expect(desktop.width).toBeLessThan(wide.width)
  expect(desktop.width / desktop.height).toBeCloseTo(1.5, 1)
  await page.setViewportSize({ width: 820, height: 1180 })
  const portrait = await size()
  expect(portrait.width).toBeLessThanOrEqual(820 - 48)
  expect(portrait.rail).toBeLessThan(portrait.width / 3)
  await page.setViewportSize({ width: 1024, height: 576 })
  expect((await size()).height).toBeLessThanOrEqual(576 - 48)
  await sections.first().click()
  await sections.and(page.locator('[data-id="diagnostics"]')).click()
  await expect(page.getByTestId(ids.app.logCopy)).toBeInViewport()
  await expect(page.getByTestId(ids.settings.close)).toBeInViewport()
})

test('设置里换一类，内容滑进来的时候，弹窗外框不会多出滚动条', async ({ page }) => {
  // 在面板挂载前就停住首帧，避免 WebKit 忙时在两次采样间播完 0.24 秒的动画。
  await page.addStyleTag({ content: `[data-testid="${ids.settings.dialog}"] main > div { animation-play-state: paused !important }` })
  await run(page, 'mountSettings')
  const sections = page.getByTestId(ids.settings.section)
  const body = page.getByTestId(ids.settings.dialog).locator('main > div')
  await expect(sections).toHaveCount(7)
  // 打开时就在第一类，所以从最后一类往回点，每一下都真的换了
  for (const section of (await sections.all()).reverse()) {
    // 结束旧面板的动画，确保下面观察到的是本次切换的首帧。
    await body.evaluate((panel) => {
      for (const animation of panel.getAnimations()) animation.finish()
    })
    await section.click()
    await expect(section).toHaveAttribute('aria-current', 'true')
    const frame = await body.evaluate((panel) => {
      const slides = panel.getAnimations().some((a) => a instanceof CSSAnimation && a.animationName === 'enter' && a.currentTime === 0)
      const paper = panel.closest('.MuiDialog-paper')
      if (!paper) throw Error('paper')
      const scrolls = ['auto', 'scroll'].includes(getComputedStyle(paper).overflowY) && paper.scrollHeight > paper.clientHeight
      return { slides, scrolls }
    })
    expect(frame, (await section.getAttribute('data-id')) ?? '').toEqual({ slides: true, scrolls: false })
  }
})
