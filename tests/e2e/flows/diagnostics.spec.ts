import { readFile } from 'node:fs/promises'
import { expect, test } from '../test.ts'

test('设置中离线下载本机日志，严重错误合并弹窗，不导出异常原文', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) window.dispatchEvent(new ErrorEvent('error', { error: new Error('secret-content'), message: 'secret-content' }))
  })
  await expect(app.critical).toHaveCount(1)
  await app.criticalClose.click()
  await expect(app.critical).toBeHidden()
  await app.settings.go('diagnostics')
  await expect(app.settings.root).toContainText('app.error')
  await expect(app.settings.root).not.toContainText('secret-content')
  await page.context().setOffline(true)
  try {
    const [download] = await Promise.all([page.waitForEvent('download'), app.logDownload.click()])
    const result = await readFile(await download.path(), 'utf8')
    await expect(app.settings.root).toContainText('已发起下载')
    expect(result).not.toContain('secret-content')
    const { events, summary } = JSON.parse(result)
    expect(summary).toMatchObject({ count: events.length, errors: 2, byLevel: { critical: 2 } })
    expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'app.error', errorType: 'Error' }), expect.objectContaining({ code: 'app.ready' })]))
  } finally {
    await page.context().setOffline(false)
  }
})

test('启动时发现空间映射损坏，核对登记表后重开，失败页能下载日志', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.books.first()).toBeVisible()
  await page.evaluate(() => localStorage.setItem('yuibook.spaces', '{'))
  await app.start()
  await expect(app.problem).toBeVisible()
  await expect(app.logDownload).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), app.logDownload.click()])
  const result = await readFile(await download.path(), 'utf8')
  expect(result).not.toMatch(/https?:\/\/|127\.0\.0\.1|space\.restored/)
  expect(JSON.parse(result).events).toContainEqual(
    expect.objectContaining({
      code: 'storage.space',
      level: 'critical',
      errorType: 'Error',
      stack: expect.arrayContaining([expect.stringMatching(/^assets\/[\w.-]+\.js:\d+:\d+$/)]),
    }),
  )
  await app.reload.click()
  await expect(app.shelf.books.first()).toBeVisible()
})
