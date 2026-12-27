import type { Locator } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { readingPreview } from '../../../packages/languages/src/native.ts'
import { expect, test, text } from '../test.ts'

// 侧栏和宽屏的设置只在 600 像素以上有。手机那一组也用电脑的样子打开，两种内核都看得到
test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } })

const box = async (it: Locator) => {
  const found = await it.boundingBox()
  if (!found) throw new Error('看不见')
  return { ...found, bottom: found.y + found.height }
}

test('最近在读在四项导航下面，和它们对齐；矮的窗口先缩这一段，设置和导入一直点得到', async ({ app, page }) => {
  await app.start()
  const recent = app.rail.getByTestId(ids.app.recent)
  await expect(recent).toHaveCount(0)
  // 在同一窗口从书架依次打开两本书。连续 goto 会在首本阅读记录写完之前卸载应用。
  for (const id of ['rasho', 'yume']) {
    await app.shelf.spine(id).click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', id)
    await app.shelf.read.click()
    await expect(app.reader.root).toHaveAttribute('data-id', id)
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    await app.reader.showHeader()
    await app.reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(recent.first()).toHaveAttribute('data-id', id)
  }
  await expect(recent).toHaveCount(2)
  await app.reopen()
  await expect(recent).toHaveCount(2)
  await expect(recent.first()).toHaveAttribute('data-id', 'yume')
  await expect(recent.first()).toContainText('%')

  const order = [app.nav.shelf, app.nav.favorites, app.nav.lookup, app.settings.open, recent.first(), recent.last(), app.openImport]
  const rows = await Promise.all(order.map(box))
  for (const [i, row] of rows.entries()) {
    expect(row.x).toBe(12)
    expect(row.width).toBe(232)
    expect(row.height).toBe(48)
    if (i) expect(row.y).toBeGreaterThanOrEqual(rows[i - 1]?.bottom ?? 0)
  }
  const seal = await box(recent.first().locator('> *').first())
  expect(seal.x + seal.width / 2).toBeCloseTo(40, 0)

  await page.setViewportSize({ width: 1280, height: 480 })
  await expect(recent.first()).toBeHidden()
  for (const it of [app.nav.shelf, app.nav.favorites, app.nav.lookup, app.settings.open, app.openImport]) await expect(it).toBeInViewport({ ratio: 1 })

  // 任务在导入上面，只有一个入口
  await app.jobs.pretend([{ id: 'align/yume', kind: 'align', bookId: 'yume', state: 'paused', done: 56, total: 100, error: 'openrouter.credit' }])
  await expect(app.jobs.entry).toHaveCount(1)
  await expect(app.jobs.entry).toHaveAttribute('data-state', 'stopped')
  expect((await box(app.jobs.entry)).bottom).toBeLessThanOrEqual((await box(app.openImport)).y)
  expect((await box(app.settings.open)).bottom).toBeLessThanOrEqual((await box(app.jobs.entry)).y)
  await app.jobs.entry.click()
  await expect(app.jobs.dialog).toBeVisible()
})

test('宽屏的“界面”先是主题与外观：预览只有一份，深浅、主题色、解释语言换了马上看得到，不请求 AI', async ({ app, services }) => {
  await app.start()
  await app.settings.go('look')
  const { preview } = app.settings
  await expect(app.settings.dialog.getByTestId(ids.settings.preview)).toHaveCount(1)
  const groups = [text('settings', 'section.look'), ...['appearance', 'app', 'explain'].map((key) => text('settings', `scope.${key}`))]
  await expect(app.settings.dialog.getByRole('heading', { level: 3 })).toHaveText(groups)

  // 从上到下：预览、深浅、主题色、界面语言、解释语言、安装与离线
  await expect(app.settings.themeColor('book')).toBeHidden()
  await app.settings.colors.click()
  const order = [preview, app.settings.theme('system'), app.settings.themeColor('book'), app.settings.language, app.settings.native, app.pwa.settingsRow]
  const rows = await Promise.all(order.map(box))
  for (const [i, row] of rows.entries()) if (i) expect(row.y).toBeGreaterThanOrEqual(rows[i - 1]?.bottom ?? 0)

  const colors = () =>
    preview.evaluate((el) => {
      const [plate, page] = el.children
      return { paper: getComputedStyle(el).backgroundColor, plate: plate && getComputedStyle(plate).backgroundColor, line: page?.children[1] && getComputedStyle(page.children[1]).borderLeftColor }
    })
  await app.settings.theme('light').click()
  const light = await colors()
  await app.settings.theme('dark').click()
  await expect.poll(async () => (await colors()).paper).not.toBe(light.paper)
  const dark = await colors()
  await app.settings.themeColor('forest').click()
  await expect.poll(async () => (await colors()).line).not.toBe(dark.line)
  expect((await colors()).plate).not.toBe(dark.plate)
  await app.settings.themeColor('book').click()
  await expect.poll(colors).toEqual(dark)

  await app.settings.native.click()
  await app.settings.nativeOption('en').click()
  await expect(preview).toContainText(readingPreview.meanings.en)
  expect(services.urls).toEqual([])

  await app.settings.dismiss()
  await expect(app.settings.open).toBeFocused()
  await expect(app.nav.shelf).toHaveAttribute('aria-current', 'page')
})
