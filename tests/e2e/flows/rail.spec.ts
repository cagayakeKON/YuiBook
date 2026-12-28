import type { Locator } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { dreamPreview } from '../../../packages/languages/src/native.ts'
import { expect, test } from '../test.ts'

// 侧栏和宽屏的设置只在 600 像素以上有。手机那一组也用电脑的样子打开，两种内核都看得到
test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } })

const box = async (it: Locator) => {
  const found = await it.boundingBox()
  if (!found) throw new Error('看不见')
  return { ...found, bottom: found.y + found.height }
}

test('书脊悬停和长按都能查看书名、作者和进度，不切换摊开的书', async ({ app, page }) => {
  await app.start()
  const spine = app.shelf.spine('rasho')
  const summary = async (area: Locator) => {
    await expect(area.locator('[data-title]')).toBeVisible()
    await expect(area).toContainText('羅生門')
    await expect(area).toContainText('芥川龍之介')
    await expect(area).toContainText(/读到\s*\d+%/)
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
  }
  await spine.hover()
  await summary(page.getByRole('tooltip'))
  await page.mouse.move(0, 0)
  await expect(page.getByRole('tooltip')).toBeHidden()
  await app.shelf.hold(spine)
  await summary(page.getByRole('menu'))
  await expect(app.shelf.menuItem('Edit')).toBeVisible()
})

test('最近在读在四项导航下面，和它们对齐；矮的窗口先缩这一段，设置和导入一直点得到', async ({ app, page }) => {
  await app.start()
  const recent = app.rail.getByTestId(ids.app.recent)
  await expect(recent).toHaveCount(0)
  await app.shelf.menu('rasho', 'Edit')
  await app.shelf.edit.title.fill('物語 第十二卷')
  await app.shelf.edit.save.click()
  await expect(app.shelf.spine('rasho').locator('strong')).toHaveText('12')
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
    if (id === 'rasho') {
      await expect(recent.first().locator('[data-seal]')).toBeVisible()
      await expect(recent.first().locator('sub')).toHaveText('12')
    }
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

test('宽屏内容区只有一份预览，深浅、主题色和解释语言即时生效，不请求 AI', async ({ app, page, services }, info) => {
  await app.start()
  await app.settings.go('look')
  const { preview, desktop } = app.settings
  await expect(desktop.getByTestId(ids.settings.preview)).toHaveCount(1)
  await expect(app.settings.dialog).toHaveCount(0)
  const [hero, mode, language] = await Promise.all([preview, app.settings.theme('system'), app.settings.language].map(box))
  expect(mode?.y).toBeGreaterThanOrEqual(hero?.bottom ?? 0)
  expect(language?.x).toBeGreaterThan((mode?.x ?? 0) + (mode?.width ?? 0))
  await expect(app.settings.themeColor('book')).toHaveAttribute('aria-pressed', 'true')
  const colors = () => preview.locator('canvas').evaluate((el: HTMLCanvasElement) => Array.from(el.getContext('2d')?.getImageData(Math.floor(el.width * 0.85), Math.floor(el.height * 0.6), 1, 1).data ?? []))
  await app.settings.theme('light').click()
  await expect.poll(colors).toHaveLength(4)
  const light = await colors()
  await app.settings.theme('dark').click()
  await expect.poll(colors).not.toEqual(light)
  const dark = await colors()
  await app.settings.themeColor('forest').click()
  await expect.poll(colors).not.toEqual(dark)
  await app.settings.themeColor('book').click()
  await expect.poll(colors).toEqual(dark)

  await app.settings.theme('light').click()
  await app.settings.themeColor('white').click()
  if (process.env.YUIBOOK_REVIEW) {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `${process.env.YUIBOOK_REVIEW}/${info.project.name}-desktop.png`, scale: 'css', animations: 'disabled' })
  }
  await app.settings.native.click()
  await app.settings.nativeOption('en').click()
  await expect(preview).toContainText(dreamPreview.meanings.en)
  expect(services.urls).toEqual([])
  await app.settings.section('look').press('ArrowLeft')
  await expect(app.settings.section('updates')).toBeFocused()
  await app.settings.section('updates').press('ArrowLeft')
  await expect(app.settings.section('diagnostics')).toBeFocused()
  await app.settings.section('diagnostics').press('ArrowLeft')
  await expect(app.settings.section('stored')).toHaveAttribute('aria-current', 'true')
  await expect(app.pwa.settingsRow).toBeVisible()
  await app.settings.dismiss()
  await expect(app.nav.shelf).toHaveAttribute('aria-current', 'page')
})

test('自定义色可试色、取消、应用和撤销，离开分类会丢弃未应用的颜色', async ({ app }) => {
  await app.start('/settings')
  const { colors, colorHex, colorApply } = app.settings
  const book = await app.color()
  await colors.click()
  await colorHex.fill('#12')
  await expect(colorApply).toBeDisabled()
  await colorHex.fill('#2a6f8a')
  await expect.poll(app.color).not.toBe(book)
  await colorHex.press('Escape')
  await expect(colors).toBeFocused()
  await expect.poll(app.color).toBe(book)
  await colors.click()
  await colorHex.fill('#2a6f8a')
  await colorApply.click()
  await expect.poll(app.color).not.toBe(book)
  await app.undo.click()
  await expect.poll(app.color).toBe(book)
  await colors.click()
  await colorHex.fill('#2a6f8a')
  await app.settings.section('account').click()
  await expect.poll(app.color).toBe(book)
})

test('桌面模型选择可撤销，按 Esc 回到发起选择的模型', async ({ app, page }) => {
  await app.start('/settings')
  await app.settings.section('models').click()
  const row = app.settings.model('hear')
  const initial = await row.getAttribute('data-model')
  await row.click()
  await app.settings.modelOption('nova-2').click()
  await expect(app.settings.modelOption('nova-2').getByRole('radio')).toBeChecked()
  await app.undo.click()
  await page.keyboard.press('Escape')
  await expect(row).toBeFocused()
  await expect(row).toHaveAttribute('data-model', initial ?? '')
})
