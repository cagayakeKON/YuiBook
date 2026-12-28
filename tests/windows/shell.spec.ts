import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, SOON, test } from './world.ts'

test('跳转列表：没开时打开任务表，只打开一次；开着时换到要去的画面', async ({ open }) => {
  const first = await open({ offline: true, args: ['--yuibook=jobs'] })
  const { app, page } = first
  await expect(app.jobs.dialog).toBeVisible()
  await app.jobs.close.click()
  await page.reload()
  await expect(app.shelf.root).toBeVisible()
  await expect(app.jobs.dialog).toBeHidden()
  await first.again('--yuibook=lookup')
  await expect(app.lookup.root).toBeVisible(SOON)
  await first.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.minimize())
  await first.again('--yuibook=favorites')
  await expect(app.favorites.root).toBeVisible(SOON)
  expect(await first.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized())).toBe(false)
})

test('记得窗口的位置和大小；上次在拔掉的屏幕上时，挪回看得见的地方', async ({ open }) => {
  const first = await open({ offline: true })
  await first.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 60, y: 70, width: 900, height: 640 }))
  await first.page.waitForTimeout(800)
  await first.quit()
  const second = await open({ offline: true, data: first.data })
  const bounds = () => second.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBounds())
  expect(await bounds()).toEqual({ x: 60, y: 70, width: 900, height: 640 })
  await second.quit()
  const path = join(first.data, 'desktop.json')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  saved.window.box = { x: 90_000, y: -40_000, width: 900, height: 640 }
  writeFileSync(path, JSON.stringify(saved))
  const third = await open({ offline: true, data: first.data })
  const seen = await third.electron.evaluate(({ BrowserWindow, screen }) => {
    const box = BrowserWindow.getAllWindows()[0]?.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 }
    const area = screen.getDisplayMatching(box).workArea
    return box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height
  })
  expect(seen).toBe(true)
})

test('没有事做时关窗口就退出；正在播放时留在托盘，任务栏和托盘的按钮管的是同一个播放器', async ({ open }) => {
  const idle = await open({ offline: true })
  const gone = idle.electron.waitForEvent('close')
  await idle.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await gone

  const { app, electron, page } = await open({ offline: true })
  const reader = await app.openBook('yume')
  await reader.toggleSound()
  const windows = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))
  const menu = (id: string) =>
    electron.evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu()
        ?.items.flatMap((m) => m.submenu?.items ?? [])
        .find((m) => m.id === id)
      return item ? { label: item.label, enabled: item.enabled } : null
    }, id)
  const press = (id: string) =>
    electron.evaluate(
      ({ Menu }, id) =>
        Menu.getApplicationMenu()
          ?.items.flatMap((m) => m.submenu?.items ?? [])
          .find((m) => m.id === id)
          ?.click(),
      id,
    )
  await expect.poll(async () => (await menu('play'))?.label).toBe('暂停')
  await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await expect.poll(windows).toEqual([false])
  const before = await reader.spoken.getAttribute('data-id').catch(() => null)
  await press('next')
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id'))).not.toBe(before)
  await press('play')
  await expect.poll(async () => (await menu('play'))?.label).toBe('播放')
  await expect.poll(windows).toEqual([false])
})
