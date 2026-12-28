import { expect, test } from './world.ts'

test('断网也能第一次打开，只有桌面版该有的东西', async ({ open, net }) => {
  const { app, page, electron } = await open({ offline: true })
  await expect(app.shelf.root).toBeVisible()
  expect(page.url()).toBe('https://localhost/')
  const seen = await page.evaluate(async () => ({
    secure: isSecureContext,
    bridge: Object.keys(window).filter((name) => name.startsWith('yuibook')),
    node: ['require', 'process', 'module', 'Buffer', 'electron'].filter((name) => name in window),
    workers: (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    lists: await Promise.all(['/sw.js', '/manifest.webmanifest', '/account.html', '/api/health', '/nothing'].map((path) => fetch(path).then((r) => r.status))),
    agent: navigator.userAgent,
  }))
  expect(seen).toMatchObject({ secure: true, bridge: ['yuibookDesktop'], node: [], workers: 0, lists: [404, 404, 404, 404, 404] })
  const prefs = await electron.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    return { count: BrowserWindow.getAllWindows().length, title: window?.getTitle(), visible: window?.isVisible() }
  })
  expect(prefs).toEqual({ count: 1, title: 'YuiBook Dev', visible: true })
  expect(net.seen).toEqual([])
  await page.screenshot({ path: 'test-results/first.png' })
})
