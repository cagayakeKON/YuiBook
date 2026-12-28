/** 只在隔离模拟器运行。点系统通知本身，覆盖 Android 的 PendingIntent 和冷启动事件保留。 */
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, adbReverse, attachApp, coldStart, ensureSerial, mainActivity, pkg } from './helper.mjs'

ensureSerial()
const home = () => adb('input', 'keyevent', 'KEYCODE_HOME')
async function tapNotification(title) {
  let bounds
  await expect
    .poll(
      () => {
        adb('cmd', 'statusbar', 'expand-notifications')
        const node = adb('uiautomator dump /data/local/tmp/yuibook-notification.xml && cat /data/local/tmp/yuibook-notification.xml')
          .split('<node ')
          .find((part) => part.includes(`text="${title}"`))
        bounds = node
          ?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
          ?.slice(1)
          .map(Number)
        return bounds
      },
      { timeout: 35000, message: `找不到系统通知 ${title}` },
    )
    .toBeDefined()
  const [left, top, right, bottom] = bounds
  adb('input', 'tap', String(Math.floor((left + right) / 2)), String(Math.floor((top + bottom) / 2)))
  // 等系统收起通知栏，再做下一次点击或返回，避免手势被通知栏消费。
  await expect.poll(() => adb('dumpsys window | grep mCurrentFocus'), { timeout: 30000 }).toContain(pkg)
}

let session = await coldStart({ clearData: true })
try {
  await session.page.evaluate(() => window.Capacitor.Plugins.YuiBookNotify.showResult({ tag: 'result', title: 'YuiResult', body: 'Done' }))
  home()
  await session.device.close()
  session = null
  // 模拟进程回收。force-stop 会连同通知一起清除。
  await expect
    .poll(
      () => {
        adb('am', 'kill', pkg)
        return adb('pidof', pkg, '||', 'true')
      },
      { timeout: 20000 },
    )
    .toBe('')
  await tapNotification('YuiResult')
  session = await attachApp()
  const { page, by } = session
  const jobs = by(ids.jobs.dialog)
  await expect(jobs).toBeVisible({ timeout: 15000 })
  await by(ids.jobs.close).click()
  await expect(jobs).toBeHidden()
  home()
  adb('am', 'start', '-W', '-n', mainActivity)
  await by(ids.shelf.read).click()
  await expect(by(ids.reader.page)).toHaveAttribute('data-state', 'ready', { timeout: 25000 })
  console.log('PASS  点结果通知冷启动直达任务，普通启动不重放')

  // 模拟识别请求，保持进度通知直到点击完成。仅使用本机服务和假密钥。
  const server = createServer((req) => req.resume())
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const job = { space: 'notification-test', jobId: 'align-notify' }
  try {
    adbReverse(`tcp:${port}`, `tcp:${port}`)
    await page.evaluate(
      async ({ job, port }) => {
        const plugins = window.Capacitor.Plugins
        await plugins.YuiBookVault.putSecret({ space: job.space, service: 'openrouter', secret: 'sk-e2e-key' })
        await plugins.YuiBookAiQueue.enqueueBatch({
          ...job,
          kind: 'align',
          title: 'YuiProgress',
          bookId: 'yume',
          debugBaseUrl: `http://127.0.0.1:${port}`,
          items: [{ itemId: 'part', service: 'openrouter', operation: 'chat', body: '{}' }],
        })
      },
      { job, port },
    )
    await expect.poll(() => adb('dumpsys', 'notification', '--noredact').includes('YuiProgress'), { timeout: 20000 }).toBe(true)
    const reading = page.url()
    home()
    await tapNotification('YuiProgress')
    await expect(jobs).toBeVisible({ timeout: 15000 })
    home()
    await tapNotification('YuiProgress')
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(jobs).toBeHidden({ timeout: 10000 })
    await expect(by(ids.reader.page)).toBeVisible()
    expect(page.url()).toBe(reading)
    console.log('PASS  点对齐进度通知回到任务，重复点击只需返回一次，保留阅读页')
    await page.evaluate((job) => window.Capacitor.Plugins.YuiBookAiQueue.cancel(job), job)
  } finally {
    server.closeAllConnections()
    server.close()
    adbReverse('--remove', `tcp:${port}`)
  }
} finally {
  adb('cmd', 'statusbar', 'collapse')
  adb('rm', '-f', '/data/local/tmp/yuibook-notification.xml')
  await session?.device.close()
  adb('am', 'force-stop', pkg)
}
