import { expect, type Page, test } from '@playwright/test'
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
  await expect(page.getByTestId(ids.settings.usageEmpty)).toBeVisible()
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
  await expect(page.getByTestId(ids.app.logDownload)).toBeVisible()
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
  await expect(used).toContainText('连不上')
  online = true
  await run(page, 'refreshCloud')
  await expect(used).toContainText('123')
})
