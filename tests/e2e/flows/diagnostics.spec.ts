import type { Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { expect, test, text } from '../test.ts'

async function copyLog(page: Page) {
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
  const clip = page.locator('html')
  await expect(clip).toHaveAttribute('data-clip', /.+/)
  return (await clip.getAttribute('data-clip')) ?? ''
}

test('设置中离线查看与复制本机日志，严重错误合并弹窗，不导出异常原文', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) window.dispatchEvent(new ErrorEvent('error', { error: new Error('secret-content'), message: 'secret-content' }))
  })
  await expect(app.critical).toHaveCount(1)
  await app.criticalClose.click()
  await expect(app.critical).toBeHidden()
  await app.settings.open.click()
  const entry = app.settings.section('diagnostics')
  await expect(entry).toContainText(text('settings', 'logs.newErrors', { count: 2 }))
  await entry.click()
  await expect(app.settings.root).toContainText('app.error')
  await expect(app.settings.root).not.toContainText('secret-content')
  await page.context().setOffline(true)
  try {
    const view = page.getByTestId(ids.settings.logConsole)
    await expect(view).toContainText('app.ready')
    await expect(view).toContainText('CRITICAL')
    const result = await copyLog(page)
    await expect(app.logCopy).toContainText(text('common', 'message.copied'))
    expect(result).not.toContain('secret-content')
    expect(result.match(/CRITICAL {2}\[app\] app\.error Error/g)).toHaveLength(2)
    expect(result).toContain('app.ready')
  } finally {
    await page.context().setOffline(false)
  }
})

test('查看诊断日志后再打开设置只提醒新错误，历史仍能查看', async ({ app, page }) => {
  const report = async () => {
    await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { error: new Error('test') })))
    await app.criticalClose.click()
    await expect(app.critical).toBeHidden()
  }
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await report()
  await app.settings.go('diagnostics')
  await expect(app.settings.root).toContainText(text('settings', 'logs.errors', { count: 1 }))
  await app.settings.dismiss()
  await app.reopen()
  await app.settings.open.click()
  const entry = app.settings.section('diagnostics')
  await expect(entry).toContainText(text('settings', 'logs.noNew'))
  await app.settings.dismiss()
  await report()
  await app.settings.open.click()
  await expect(entry).toContainText(text('settings', 'logs.newErrors', { count: 1 }))
  await entry.click()
  await expect(app.settings.root).toContainText(text('settings', 'logs.errors', { count: 2 }))
})

test('启动时发现空间映射损坏，核对登记表后重开，失败页能复制日志', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await page.evaluate(() => localStorage.setItem('yuibook.spaces', '{'))
  await app.start()
  await expect(app.problem).toBeVisible()
  await expect(app.logCopy).toBeVisible()
  const result = await copyLog(page)
  expect(result).not.toMatch(/https?:\/\/|127\.0\.0\.1|space\.restored/)
  expect(result).toMatch(/CRITICAL .*storage\.space Error .*assets\/[\w.-]+\.js:\d+:\d+/)
  await app.reload.click()
  await expect(app.shelf.books.first()).toBeVisible()
})

test('剪贴板不可用时仍能手动选择日志，失败警告实时追加且不会带出原文', async ({ app, page }) => {
  await app.start()
  await app.settings.go('diagnostics')
  await page.evaluate(
    () =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new TypeError('private input')
          },
        },
      }) && true,
  )
  await app.logCopy.click()
  await expect(page.getByTestId(ids.app.logManual)).toHaveValue(/app.ready/)
  const log = page.getByTestId(ids.settings.logConsole)
  await expect(log).toContainText('clipboard.failed')
  await expect(log).toContainText('TypeError')
  await expect(log).not.toContainText('private input')
  const copied = await copyLog(page)
  expect(copied).toMatch(/WARNING .*clipboard\.failed .*TypeError/)
  expect(copied).not.toContain('private input')
})

test('最低级别决定实际记录、显示和复制，重开后保留选择', async ({ app, page }) => {
  await app.start()
  await app.settings.go('diagnostics')
  const level = (value: string) => page.getByTestId(ids.settings.logLevel).and(page.locator(`[data-id="${value}"]`))
  const output = page.getByTestId(ids.settings.logConsole)
  await expect(level('info')).toHaveAttribute('aria-pressed', 'true')
  await expect(output).toContainText(text('common', 'diagnostics.events.app_ready'))
  const ready = await output.locator('[data-level=info]').filter({ hasText: 'app.ready' }).count()
  await level('error').click()
  await expect(output).not.toContainText('app.ready')
  await app.settings.dismiss()
  await app.reopen()
  await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { error: new Error('private') })))
  await app.criticalClose.click()
  await app.settings.go('diagnostics')
  await expect(level('error')).toHaveAttribute('aria-pressed', 'true')
  await expect(output).toContainText('CRITICAL')
  const result = await copyLog(page)
  expect(result).toContain('CRITICAL')
  expect(result).not.toMatch(/INFO|WARNING|private/)
  await level('warning').click()
  await expect(output).toContainText('CRITICAL')
  await expect(output).not.toContainText('app.ready')
  await level('info').click()
  await expect(output.locator('[data-level=info]').filter({ hasText: 'app.ready' })).toHaveCount(ready)
})

test('一万行上限下按需加载历史，能回到最新，复制包含还没滚到的行', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('yuibook.diagnostics') && k.endsWith('/guest'))
    if (!key) throw Error('Missing guest log')
    const now = Date.now()
    localStorage.setItem(key, JSON.stringify(Array.from({ length: 10001 }, (_, i) => ({ area: 'jobs', level: 'info', code: 'task.done', operation: i, time: now - 10001 + i }))))
  })
  await app.settings.go('diagnostics')
  const log = page.getByTestId(ids.settings.logConsole)
  await expect(page.getByTestId(ids.settings.logSummary)).toHaveAttribute('data-count', '10000')
  await expect(log).toContainText('task.done #10000')
  await expect(log).not.toContainText('task.done #9750 ')
  await log.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(log).toContainText('task.done #9750 ')
  await expect(page.getByTestId(ids.settings.logLatest)).toBeVisible()
  await page.getByTestId(ids.settings.logLatest).click()
  await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(3)
  const result = (await copyLog(page)).split('\n')
  expect(result).toHaveLength(10000)
  expect(result[0]).toContain('task.done #1 ')
  expect(result.at(-1)).toContain('task.done #10000 ')
})
