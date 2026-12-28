import { ids } from '@yuibook/web/src/testids.ts'
import { dreamPreview, readingPreview } from '../../../packages/languages/src/native.ts'
import { GOOD } from '../../fakes/services.ts'
import { expect, test, text } from '../test.ts'

test('更新独立成页，手机返回原入口，宽屏用键盘切换分类', async ({ app, page }) => {
  await app.start('/settings')
  const panel = page.getByTestId(ids.pwa.updatePanel)
  const updates = app.settings.section('updates')
  await expect(updates).toContainText(text('settings', 'section.updates'))
  await expect(panel).toHaveCount(0)
  await updates.click()
  await expect(panel).toHaveCount(1)
  await expect(panel).toContainText(text('pwa', 'update.currentVersion'))
  await expect(panel).toContainText(text('pwa', 'update.latest'))
  await expect(panel.getByTestId(ids.pwa.check)).toBeInViewport()
  if ((page.viewportSize()?.width ?? 0) < 600) {
    await app.settings.back.click()
    await expect(updates).toBeFocused()
    await expect(updates).toBeInViewport()
  } else {
    await expect(updates).toHaveAttribute('aria-current', 'true')
    await updates.press('Home')
    await expect(app.settings.section('look')).toBeFocused()
  }
  await expect(panel).toHaveCount(0)
})

test('设置在手机底栏第四位，平板从侧栏进入独立设置页', async ({ app, page }) => {
  await app.start()
  await expect(app.settings.open).toHaveCount(1)
  if ((page.viewportSize()?.width ?? 0) >= 600) {
    await expect(app.tabs).toBeHidden()
    await app.settings.open.click()
    await expect(app.settings.desktop).toBeVisible()
    await expect(app.settings.dialog).toHaveCount(0)
    await expect(page).toHaveURL(/\/settings$/)
    await expect(app.settings.open).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await expect(app.nav.shelf).toHaveAttribute('aria-current', 'page')
    return
  }

  const buttons = app.tabs.getByRole('button')
  const labels = ['shelf', 'favorites', 'lookup', 'settings'] as const
  const checkLabels = async (lang: 'zh-Hans' | 'en') => {
    await expect(buttons).toHaveCount(labels.length)
    await expect(buttons).toHaveText(['', '', '', ''])
    for (const [i, key] of labels.entries()) await expect(buttons.nth(i)).toHaveAccessibleName(text('common', `nav.${key}`, {}, lang))
  }
  await checkLabels('zh-Hans')
  await page.setViewportSize({ width: 360, height: 800 })
  // 换栏目时只移动选中标记，底栏的尺寸、底色、分隔线和四个图标保持一致。
  const appearance = () =>
    app.tabs.evaluate((bar) => ({
      top: bar.getBoundingClientRect().top,
      height: bar.clientHeight,
      background: getComputedStyle(bar).backgroundColor,
      divider: getComputedStyle(bar, '::before').height,
      icons: [...bar.querySelectorAll('svg path')].map((path) => path.getAttribute('d')),
    }))
  const shelfBar = await appearance()
  expect(shelfBar.icons).toHaveLength(4)
  expect(shelfBar.divider).toBe('1px')
  for (const key of ['favorites', 'lookup', 'settings'] as const) {
    await app.nav[key].click()
    await expect(app.nav[key]).toHaveAttribute('aria-current', 'page')
    await checkLabels('zh-Hans')
    expect(await appearance()).toEqual(shelfBar)
  }
  await expect(app.settings.page).toBeVisible()
  await expect(app.settings.dialog).toBeHidden()
  await expect(app.settings.close).toBeHidden()
  await expect(app.settings.back).toBeHidden()
  await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
  await expect(app.settings.displayMode).toBeVisible()
  await app.settings.language.click()
  await app.settings.languageOption('en').click()
  await checkLabels('en')
  const sizes = await buttons.evaluateAll((els) =>
    els.map((el) => {
      const { left, right, width, height } = el.getBoundingClientRect()
      return { left, right, width, height, fits: [...el.children].every((child) => child.scrollWidth <= child.clientWidth) }
    }),
  )
  for (const size of sizes) {
    expect(size.width).toBeCloseTo(sizes[0]?.width ?? 0, 0)
    expect(size.height).toBeGreaterThanOrEqual(44)
    expect(size.left).toBeGreaterThanOrEqual(0)
    expect(size.right).toBeLessThanOrEqual(360)
    expect(size.fits).toBe(true)
  }
  await app.nav.settings.click()
  await expect(app.settings.displayMode).toBeVisible()
  await app.settings.section('diagnostics').click()
  await app.nav.lookup.click()
  await expect(app.lookup.root).toBeVisible()
  await expect(app.settings.root).toBeHidden()
  await app.nav.settings.click()
  await expect(app.settings.section('account')).toBeVisible()

  // 窗口重新变宽时仍在诊断日志，可以从侧栏回书架。
  await app.settings.section('diagnostics').click()
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(app.tabs).toBeHidden()
  await expect(app.settings.desktop).toBeVisible()
  await expect(app.settings.section('diagnostics')).toHaveAttribute('aria-current', 'true')
  await app.settings.dismiss()
  await expect(app.settings.root).toBeHidden()
  await expect(app.shelf.root).toBeVisible()
})

test('手机从收藏进入设置，返回逐层退出，再点设置直接回到分类', async ({ app, page, services }) => {
  void services
  if ((page.viewportSize()?.width ?? 0) >= 600) return
  await app.start('/favorites')
  await app.settings.go('models')
  await (await app.settings.revealModel('hear')).click()
  await expect(app.settings.sheet).toBeVisible()
  await page.goBack()
  await expect(app.settings.sheet).toBeHidden()
  await expect(app.settings.model('hear')).toBeVisible()
  await page.goBack()
  await expect(app.settings.section('models')).toBeVisible()
  await page.goBack()
  await expect(app.favorites.root).toBeVisible()
  await app.settings.go('models')
  await (await app.settings.revealModel('text')).click()
  await expect(app.settings.back).toBeFocused()
  await app.nav.settings.click()
  await expect(app.settings.section('models')).toBeVisible()
  await app.nav.shelf.click()
  await app.shelf.read.click()
  await expect(app.reader.root).toBeVisible()
  await expect(app.tabs).toBeHidden()
})

test('换成英语，整个界面都换；关掉再打开还是英语，再换回中文', async ({ app, page }) => {
  await app.start()
  await expect(app.nav.shelf).toHaveAccessibleName(text('common', 'nav.shelf'))
  await app.settings.go('look')
  await app.settings.language.click()
  await app.settings.languageOption('en').click()
  await app.settings.dismiss()

  await expect(app.nav.shelf).toHaveAccessibleName(text('common', 'nav.shelf', {}, 'en'))
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await app.reopen()
  await expect(app.nav.shelf).toHaveAccessibleName(text('common', 'nav.shelf', {}, 'en'))

  await app.settings.go('look')
  await app.settings.language.click()
  await app.settings.languageOption('zh-Hans').click()
  await expect(app.nav.shelf).toHaveAccessibleName(text('common', 'nav.shelf'))
})

test('手机语言原地展开，宽屏保留解释预览，不请求 AI', async ({ app, services }) => {
  await app.start()
  await app.settings.go('look')
  for (const code of ['en', 'ja', 'zh-Hans'] as const) {
    await app.settings.native.click()
    await app.settings.nativeOption(code).click()
    const phone = await app.settings.phone.isVisible()
    if (phone) {
      await expect(app.settings.sheet).toBeHidden()
      await expect(app.settings.native).toBeFocused()
      await app.settings.native.click()
      await expect(app.settings.nativeOption(code)).toHaveAttribute('aria-pressed', 'true')
      await expect(app.settings.preview).toHaveCount(0)
      await expect(app.settings.sheet).toHaveCount(0)
      await app.settings.native.click()
      await expect(app.settings.native).toHaveAttribute('aria-expanded', 'false')
    } else await expect(app.settings.preview).toContainText(((await app.settings.desktop.isVisible()) ? dreamPreview : readingPreview).meanings[code])
  }
  expect(services.urls).toEqual([])
})

test('手机三种背景切换后在书架、收藏、查询和设置保持一致，宽屏不显示此选项', async ({ app, page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 600, '手机布局')
  await app.start('/settings')
  const mode = (value: string) => page.getByTestId(ids.settings.phoneBackground).and(page.locator(`[data-id="${value}"]`))
  await app.settings.colors.click()
  await expect(mode('gradient')).toHaveAttribute('aria-pressed', 'true')
  // 手机色名铺满四列的格子，不能被共用色块的 44px 圆形按钮样式挤断。
  const swatch = app.settings.themeColor('forest')
  await expect(swatch).toBeVisible()
  expect(await swatch.evaluate((el) => el.clientWidth)).toBeGreaterThan(55)
  for (const value of ['tint', 'flat', 'gradient']) {
    await mode(value).click()
    await app.settings.sheetClose.click()
    const check = async (root: import('@playwright/test').Locator) => {
      if (value === 'gradient') await expect(root).toHaveCSS('background-image', /gradient/)
      else await expect(root).toHaveCSS('background-image', 'none')
    }
    await check(app.settings.phone)
    await app.nav.shelf.click()
    await check(app.shelf.root.locator('.page-inner'))
    await app.nav.lookup.click()
    await check(page.getByTestId(ids.lookup.page))
    await app.nav.favorites.click()
    await check(app.favorites.root)
    const header = app.favorites.root.locator('header').first()
    const headColor = await header.evaluate((el) => getComputedStyle(el.parentElement ?? el).backgroundColor)
    expect(headColor === 'rgba(0, 0, 0, 0)').toBe(value !== 'tint')
    await app.favorites.open('瓜実顔')
    await check(app.favorites.detail.root)
    await app.favorites.leave()
    await app.settings.open.click()
    await app.reopen()
    await app.settings.colors.click()
    await expect(mode(value)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.setViewportSize({ width: 600, height: 850 })
  await expect(app.settings.desktop).toBeVisible()
  await expect(page.getByTestId(ids.settings.phoneBackground)).toHaveCount(0)
})

test('选深色，关掉再打开还是深色；跟随系统时听系统的', async ({ app, page }) => {
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  await app.start()
  await app.settings.go('look')
  await app.settings.chooseMode('dark')
  await app.settings.dismiss()
  expect(await scheme()).toBe('dark')
  await app.reopen()
  expect(await scheme()).toBe('dark')

  await app.settings.go('look')
  await app.settings.chooseMode('system')
  expect(await scheme()).toBe('light dark')
})

test.describe('手动主题色', () => {
  test('自定义纯白用白底靛蓝，重开后阅读仍是纯白，深色外观保留深底', async ({ app, page }, info) => {
    const white = 'rgb(255, 255, 255)'
    const indigo = 'rgb(63, 81, 181)'
    const preview = async (name: string) => {
      if (!process.env.YUIBOOK_REVIEW) return
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: `${process.env.YUIBOOK_REVIEW}/${info.project.name}-${name}.png`, scale: 'css', animations: 'disabled' })
    }
    await page.addInitScript(() => localStorage.setItem('yuibook.pwa.installHintSeen', '1'))
    await app.start()
    await app.settings.go('look')
    await app.settings.colors.click()
    await app.settings.themeColorCustom.fill('#ffffff')
    if (await app.settings.desktop.isVisible()) {
      await expect(app.settings.themeColor('white')).toHaveAttribute('aria-pressed', 'true')
      await app.settings.colorApply.click()
      await expect(app.settings.themeColorValue).toHaveText(text('settings', 'desktop.white'))
    } else await expect(app.settings.themeColorValue).toContainText('#FFFFFF')
    await expect.poll(app.color).toBe(indigo)
    await preview('settings')
    await app.settings.dismiss()
    await expect(page.locator('body')).toHaveCSS('background-color', white)
    await expect(app.shelf.read).toHaveCSS('background-color', indigo)
    await expect(app.shelf.read).toHaveCSS('color', white)
    await preview('shelf')
    const reader = await app.openBook('yume')
    await expect(reader.root).toHaveCSS('background-color', white)
    await reader.openQuietly('c001-0003')
    await preview('reader')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(reader.root).not.toHaveCSS('background-color', white)
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(reader.root).toHaveCSS('background-color', white)
  })

  test('默认跟随当前书；选色板、键盘切换、自定义取色实时生效并独立于深浅色，换书、阅读、导航和重载均保持固定，切回跟随立即恢复当前书配色', async ({ app, page }) => {
    test.slow()
    const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
    await app.start()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
    const yumeColor = await app.color()

    // 打开外观设置：默认勾选“跟随当前书”
    await app.settings.go('look')
    await app.settings.showPalette()
    await expect(app.settings.themeColor('book')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.settings.themeColor('forest')).toHaveAttribute('aria-checked', 'false')
    await expect(app.settings.themeColor('forest')).toHaveAccessibleName(text('settings', 'themeColor.swatches.forest'))

    // 单击色板立即生效、显示勾选并保持深浅模式独立
    await app.settings.themeColor('forest').click()
    await app.settings.showPalette()
    await expect(app.settings.themeColor('forest')).toHaveAttribute('aria-checked', 'true')
    await expect(app.settings.themeColor('forest').locator('svg')).toHaveCount(1)
    await expect(app.settings.themeColor('book')).toHaveAttribute('aria-pressed', 'false')
    await expect(app.settings.themeColorValue).toHaveText(text('settings', 'themeColor.swatches.forest'))
    await expect.poll(app.color).not.toBe(yumeColor)
    const forestLight = await app.color()
    expect(await scheme()).toBe('light dark')

    // 切换深浅外观不影响手动主题色
    const phone = await app.settings.phone.isVisible()
    if (phone) await app.settings.sheetClose.click()
    await app.settings.chooseMode('dark')
    if (phone) await app.settings.colors.click()
    expect(await scheme()).toBe('dark')
    await expect(app.settings.themeColor('forest')).toHaveAttribute('aria-checked', 'true')
    const forestDark = await app.color()
    expect(forestDark).not.toBe(forestLight)
    if (phone) await app.settings.sheetClose.click()
    await app.settings.chooseMode('light')
    if (phone) await app.settings.colors.click()
    expect(await scheme()).toBe('light')
    expect(await app.color()).toBe(forestLight)

    // 键盘方向键、Home、End 可切换命名色板
    await app.settings.themeColor('forest').focus()
    await page.keyboard.press('ArrowRight')
    await expect(app.settings.themeColor('teal')).toHaveAttribute('aria-checked', 'true')
    await expect(app.settings.themeColorValue).toHaveText(text('settings', 'themeColor.swatches.teal'))
    await page.keyboard.press('Home')
    await expect(app.settings.themeColor('crimson')).toHaveAttribute('aria-checked', 'true')
    const crimsonLight = await app.color()
    expect(crimsonLight).not.toBe(forestLight)
    await page.keyboard.press('End')
    await expect(app.settings.themeColor('plum')).toHaveAttribute('aria-checked', 'true')
    await app.settings.themeColor('crimson').click()
    await app.settings.dismiss()

    // 书架换书、进入阅读、收藏、查询和重载期间，手动主题色保持固定；书籍封面保留各自配色
    const coverHeroBefore = await app.shelf.cover('rasho').evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).getPropertyValue('--hero'))
    await app.shelf.spine('rasho').click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
    expect(await app.color()).toBe(crimsonLight)
    const coverHeroAfter = await app.shelf.cover('rasho').evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).getPropertyValue('--hero'))
    expect(coverHeroAfter).toBe(coverHeroBefore)

    await app.shelf.read.click()
    await expect(app.reader.root).toHaveAttribute('data-id', 'rasho')
    expect(await app.color()).toBe(crimsonLight)

    await app.reader.showHeader()
    await app.reader.back.click()
    await app.nav.favorites.click()
    await expect(app.favorites.root).toBeVisible()
    expect(await app.color()).toBe(crimsonLight)

    await app.nav.lookup.click()
    await expect(app.lookup.root).toBeVisible()
    expect(await app.color()).toBe(crimsonLight)

    await app.reopen()
    expect(await app.color()).toBe(crimsonLight)

    // 自定义取色实时生效并持久化
    await app.settings.go('look')
    await app.settings.colors.click()
    await expect(app.settings.themeColor('crimson')).toHaveAttribute('aria-checked', 'true')
    await app.settings.themeColorCustom.fill('#2a6f8a')
    await app.settings.showPalette()
    if (await app.settings.desktop.isVisible()) {
      await app.settings.colorApply.click()
      await expect(app.settings.colors).toHaveAttribute('data-selected', '')
    } else await expect(app.settings.themeColorCustom).toHaveAttribute('data-state', 'selected')
    await expect(app.settings.themeColor('crimson')).toHaveAttribute('aria-checked', 'false')
    await expect(app.settings.themeColorValue).toContainText('#2A6F8A')
    const customLight = await app.color()
    expect(customLight).not.toBe(crimsonLight)
    await app.settings.dismiss()

    await app.reopen()
    expect(await app.color()).toBe(customLight)

    // 切回“跟随当前书”后立即恢复当前打开书（rasho）的配色，再换书恢复随书变化
    await app.settings.go('look')
    await app.settings.showPalette()
    await app.settings.themeColor('book').click()
    if ((await app.settings.colors.getAttribute('aria-expanded')) === 'false') await app.settings.showPalette()
    await expect(app.settings.themeColor('book')).toHaveAttribute('aria-pressed', 'true')
    if (await app.settings.desktop.isVisible()) await expect(app.settings.colors).not.toHaveAttribute('data-selected', '')
    else await expect(app.settings.themeColorCustom).toHaveAttribute('data-state', 'idle')
    await expect.poll(app.color).not.toBe(customLight)
    const rashoColor = await app.color()
    await app.settings.dismiss()

    await app.nav.shelf.click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
    expect(await app.color()).toBe(rashoColor)
    await app.shelf.spine('yume').click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
    await expect.poll(app.color).toBe(yumeColor)
  })

  test('旧版缺失或损坏的主题色设置安全回退为跟随当前书', async ({ app, page }) => {
    await app.start()
    const yumeColor = await app.color()

    // 写入缺少 themeColor 的旧版设置和损坏值，重载后都安全回退为跟随当前书
    for (const raw of [
      { state: { theme: 'light', zoom: 1 }, version: 3 },
      { state: { theme: 'light', themeColor: 'not-a-valid-hex' }, version: 3 },
    ]) {
      await page.evaluate((payload) => {
        const key = Object.keys(localStorage).find((k) => k.endsWith('yuibook.settings')) ?? 'yuibook.settings'
        localStorage.setItem(key, JSON.stringify(payload))
      }, raw)
      await app.start('/')
      expect(await app.color()).toBe(yumeColor)
      await app.settings.go('look')
      await app.settings.showPalette()
      await expect(app.settings.themeColor('book')).toHaveAttribute('aria-pressed', 'true')
      await app.settings.dismiss()
    }
  })

  test('360px 窄屏竖屏下中英文主题色行无横向溢出、触控目标足够大并即时更新阅读预览', async ({ app, page }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    await page.setViewportSize({ width: 360, height: 800 })
    await app.start('/settings')
    await expect(app.settings.displayMode).toBeVisible()
    await app.settings.colors.click()

    const checkGeometry = async () => {
      const report = await page.evaluate(
        ([optionId, customId]) => {
          const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
          const controls = [...document.querySelectorAll(`[data-testid="${optionId}"], [data-testid="${customId}"]`)]
          const tooSmall = controls
            .map((el) => {
              const box = (el.matches('input') && el.closest('label')) || el
              const r = box.getBoundingClientRect()
              const more = getComputedStyle(box, '::after')
              const grown = more.position === 'absolute' && more.content !== 'none'
              const w = Math.max(r.width, grown ? Number.parseFloat(more.width) : 0)
              const h = Math.max(r.height, grown ? Number.parseFloat(more.height) : 0)
              return { id: el.getAttribute('data-id') ?? 'custom', w: Math.round(w), h: Math.round(h), right: Math.round(r.right) }
            })
            .filter((item) => item.w < 43.5 || item.h < 43.5 || item.right > 361)
          return { overflow, count: controls.length, tooSmall }
        },
        [ids.settings.themeColor, ids.settings.themeColorCustom] as const,
      )
      expect(report.overflow).toBe(false)
      expect(report.count).toBe(10)
      expect(report.tooSmall).toEqual([])
    }

    await checkGeometry()
    const beforePreview = await app.settings.preview.evaluate((el) => getComputedStyle(el).backgroundColor)
    await app.settings.themeColor('forest').click()
    await app.settings.showPalette()
    await expect(app.settings.themeColor('forest')).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => app.settings.preview.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(beforePreview)

    await app.settings.sheetClose.click()
    await app.settings.language.click()
    await app.settings.languageOption('en').click()
    await expect(app.settings.themeColorValue).toHaveText(text('settings', 'themeColor.swatches.forest', {}, 'en'))
    await app.settings.colors.click()
    await checkGeometry()
  })
})

test.describe('密钥', () => {
  test('不对的不存；对的连上以后看得到用了多少；关掉再打开还在；断开可以撤销', async ({ app, page, services }) => {
    await app.start()
    await app.settings.go('keys')
    const key = app.settings.key('openrouter')
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await key.enter.click()
    await expect(app.settings.typeKey).toBeFocused()
    await expect(app.settings.typeKey).toHaveAttribute('type', 'password')
    await expect(app.settings.createKey).toHaveAttribute('href', /^https:\/\/openrouter\.ai\//)
    await app.settings.typeKey.fill('sk-or-v1-wrong')
    await app.settings.connect.click()
    await expect(app.settings.keyStatus).toHaveText(text('settings', 'keys.problem.unknown', { service: 'OpenRouter' }))
    await expect(key.row).toHaveAttribute('data-state', 'none')

    await app.settings.typeKey.fill(` ${GOOD.openrouter} `)
    await app.settings.typeKey.press('Enter')
    await expect(key.row).toHaveAttribute('data-state', 'on')
    await expect(key.row).toContainText(text('settings', 'keys.tail', { tail: '3f9a' }))
    await expect(key.row).toContainText(text('settings', 'keys.used', { used: '1.32', limit: '10.00' }))

    services.limit = null
    await app.reopen()
    await app.settings.go('keys')
    await expect(key.row).toContainText(text('settings', 'keys.noLimit', { used: '1.32', service: 'OpenRouter' }))
    // 密钥不出现在画面、设置和地址里
    expect(await page.evaluate(() => document.body.innerHTML + JSON.stringify(localStorage))).not.toContain('made-up')
    expect(services.urls.join()).not.toContain('made-up')

    if (await app.settings.desktop.isVisible()) {
      await key.disconnect.click()
      await app.settings.keyCancel.click()
      await expect(key.row).toHaveAttribute('data-state', 'on')
    }
    await key.disconnect.click()
    if (await app.settings.desktop.isVisible()) await app.settings.keyConfirm.click()
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await app.undo.click()
    await expect(key.row).toHaveAttribute('data-state', 'on')
    await key.disconnect.click()
    if (await app.settings.desktop.isVisible()) await app.settings.keyConfirm.click()
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await app.reopen()
    await app.settings.go('keys')
    await expect(key.enter).toBeEnabled()
    await expect(key.row).toHaveAttribute('data-state', 'none')
  })
  test('Deepgram 单独一把，只说连上了', async ({ app, services }) => {
    await app.start()
    await app.settings.go('keys')
    const key = app.settings.key('deepgram')
    await key.enter.click()
    await app.settings.typeKey.fill(GOOD.deepgram)
    await app.settings.connect.click()
    await expect(key.row).toContainText(text('settings', 'keys.tail', { tail: '71c0' }))
    await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'none')
    expect(services.urls.every((u) => u.startsWith('https://api.deepgram.com/v1/listen'))).toBe(true)
  })
})

test.describe('模型', () => {
  test('四件事都有默认的；换一个，关掉再打开还是它；全部换回默认可以撤销', async ({ app, services }) => {
    await app.start()
    await app.settings.go('models')
    const { model, modelOption, modelReset, revealModel } = app.settings
    for (const use of ['text', 'speech', 'hear', 'decide'] as const) {
      const row = await revealModel(use)
      await expect(row).toHaveAttribute('data-model', /./)
      await expect(row).toContainText(text('settings', 'models.default'))
    }
    // 没有密钥，也没有点进去，就不去问
    expect(services.urls).toEqual([])
    await expect(modelReset).toHaveCount(0)

    await (await revealModel('text')).click()
    await expect(modelOption('google/gemini-4-hydrogen').getByRole('radio')).toBeChecked()
    await expect(modelOption('google/gemini-4-hydrogen')).toContainText(text('settings', 'models.cost.book', { dollars: '3.2' }))
    await modelOption('google/gemini-3.5-flash-lite').click()
    await app.settings.back.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    await (await revealModel('hear')).click()
    await modelOption('nova-2').click()

    await app.reopen()
    await app.settings.go('models')
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    await expect(await revealModel('hear')).toHaveAttribute('data-model', 'nova-2')
    await expect(await revealModel('speech')).toContainText(text('settings', 'models.default'))
    await modelReset.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-4-hydrogen')
    await app.undo.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    // 兼容 model 引用检查
    await expect(model('text')).toBeVisible()
  })
  test('连不上时还能选推荐的，再试一次就列出别的；用名字找；不合用的不列', async ({ app, services }) => {
    const { model, modelOption, modelOptions, modelSearch, modelCount, modelRetry } = app.settings
    services.down = true
    await app.start()
    await app.settings.go('models')
    await model('text').click()
    await expect(modelRetry).toBeVisible()
    await expect(modelOptions).toHaveCount(3)
    await modelSearch.fill('google/gemini-4-hydrogen')
    await expect(modelOptions).toHaveCount(1)
    await expect(modelOption('google/gemini-4-hydrogen').getByRole('radio')).toBeChecked()
    await modelSearch.clear()
    services.down = false
    await modelRetry.click()
    await expect(modelCount).toBeVisible()
    await expect(modelOption('maker/no-format')).toHaveCount(0)
    await expect(modelOption('maker/writer-1:batch')).toHaveCount(0)
    await modelSearch.fill('writer')
    await expect(modelOptions).toHaveCount(2)
    await expect(modelOption('maker/writer-1')).toContainText(text('settings', 'models.blind'))
    await modelOption('maker/writer-1').click()
    await modelSearch.fill('nothing like this')
    await expect(modelCount).toHaveText(text('settings', 'models.nothing'))
    await app.settings.back.click()
    await expect(model('text')).toContainText('Maker: Writer 1')

    // 没有网的时候也记得它叫什么
    services.down = true
    await app.reopen()
    await app.settings.go('models')
    await expect(model('text')).toContainText('Maker: Writer 1')
  })
  test('没有密钥时只提示，在密钥页填写；填好以后，选了的模型下线了会说', async ({ app, services }) => {
    const { modelOption, modelNotice, revealModel } = app.settings
    await app.start()
    await app.settings.go('models')
    if (await modelNotice.isVisible()) await expect(modelNotice).toContainText(text('settings', 'models.noKeys'))
    await (await revealModel('decide')).click()
    await modelOption('typesafe/jev-1.16').click()
    await app.settings.back.click()
    if (await app.settings.desktop.isVisible()) {
      await app.settings.modelKeys.click()
    } else {
      await expect(app.settings.modelKeys).toHaveCount(0)
      if (await app.settings.phone.isVisible()) await app.settings.back.click()
      await app.settings.section('keys').click()
    }
    await app.settings.key('openrouter').enter.click()
    await app.settings.typeKey.fill(GOOD.openrouter)
    await app.settings.connect.click()
    await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')

    services.gone.add('typesafe/jev-1.16')
    await app.reopen()
    await app.settings.go('models')
    if (await modelNotice.isVisible()) await expect(modelNotice).toContainText(text('settings', 'models.noKey', { service: 'Deepgram' }))
    await expect(await revealModel('decide')).toContainText(text('settings', 'models.gone'))
    await expect(await revealModel('text')).not.toContainText(text('settings', 'models.gone'))
  })
  test('按 Esc 退出模型选择，桌面停在 AI 设置，手机回到设置首页', async ({ app, page }) => {
    await app.start()
    await app.settings.go('models')
    await (await app.settings.revealModel('hear')).click()
    if (await app.settings.sheet.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(app.settings.sheet).toBeHidden()
      await expect(app.settings.model('hear')).toBeVisible()
    } else {
      await expect(app.settings.back).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(app.settings.model('hear')).toBeVisible()
    }
    await page.keyboard.press('Escape')
    if (await app.settings.page.isVisible()) {
      await expect(app.settings.section('models')).toBeVisible()
      await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    } else {
      await expect(app.settings.dialog).toHaveCount(0)
    }
  })
})

test.describe('手机独立设置新界面', () => {
  test('AI 按用途折叠展开、共享密钥即时同步、关闭选型保留展开与位置', async ({ app, page, services }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    await app.start()
    await app.settings.go('models')

    // 默认展开“解释与查询”，另外两组收起
    await expect(app.settings.aiGroup('text')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.model('text')).toBeVisible()

    // 切到朗读，自动收起解释与查询；仅展示 AI 模型和声音，不发生成请求
    await app.settings.aiGroup('speech').click()
    await expect(app.settings.aiGroup('text')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('speech')).toBeVisible()
    await expect(app.settings.voice).toBeVisible()
    await expect(app.settings.aiProvider('openrouter')).toBeVisible()
    expect(services.count.said).toBe(0)

    // 切到录音对齐，点语音识别打开紧凑底部面板，关闭后仍停在录音对齐组
    await app.settings.aiGroup('align').click()
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'false')
    await app.settings.model('hear').click()
    await expect(app.settings.sheet).toBeVisible()
    await app.settings.modelOption('nova-2').click()
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('hear')).toHaveAttribute('data-model', 'nova-2')

    // 点对齐判断进入完整选型页，返回后仍保持录音对齐展开
    await app.settings.model('decide').click()
    await expect(app.settings.modelSearch).toBeVisible()
    await app.settings.back.click()
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('decide')).toBeFocused()

    await expect(app.settings.aiProvider('openrouter')).toBeVisible()
    await expect(app.settings.aiProvider('openrouter')).not.toHaveRole('button')
    await expect(app.settings.aiProvider('openrouter')).toContainText(text('settings', 'phone.keys.notConnected', { service: 'OpenRouter' }))
    await expect(app.settings.section('keys')).toHaveCount(0)
    await app.settings.back.click()
    await expect(app.settings.section('keys')).toHaveCount(1)
    await app.settings.section('keys').click()
    await app.settings.key('openrouter').enter.click()
    await app.settings.typeKey.fill(GOOD.openrouter)
    await app.settings.connect.click()
    await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')
    await app.settings.back.click()
    await expect(app.settings.section('keys')).toBeFocused()
    await expect(app.settings.section('keys')).toContainText(text('settings', 'phone.keys.oneLinked'))
    await app.settings.section('models').click()
    await app.settings.aiGroup('align').click()
    await expect(app.settings.aiProvider('openrouter')).toHaveCount(0)
    await expect(app.settings.aiProvider('deepgram')).toBeVisible()
    await app.settings.aiGroup('text').click()
    await expect(app.settings.aiProvider('openrouter')).toHaveCount(0)
    await app.settings.back.click()
    await expect(app.settings.section('keys')).toContainText(text('settings', 'phone.keys.oneLinked'))
  })

  test('从 AI 设置查看用量和已存内容，返回恢复原分组及用量入口', async ({ app, page }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    await app.start()
    await app.usage.pretend()
    await app.settings.go('models')
    await app.settings.aiGroup('speech').click()
    await app.settings.aiUsage.click()
    await app.usage.span('week').click()
    await app.usage.by('tokens').click()
    await app.usage.use('speech').click()
    await app.usage.toggle.click()
    await app.usage.table.getByTestId(ids.settings.usageDay).first().click()
    await expect(app.usage.chosen).toHaveCount(1)
    const total = await app.usage.total.innerText()
    await app.usage.shortcut.click()
    await expect(app.usage.rows).toHaveCount(5)
    await page.goBack()
    await expect(app.usage.shortcut).toBeVisible()
    await expect(app.usage.shortcut).toBeFocused()
    await expect(app.usage.span('week')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.usage.by('tokens')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.usage.use('speech')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.usage.chosen).toHaveCount(1)
    await expect(app.usage.total).toHaveText(total)
    await page.goBack()
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.aiUsage).toBeFocused()
    await page.goBack()
    await expect(app.settings.section('models')).toBeFocused()
  })

  test('已存内容从首页直达，返回直接回首页，明确提示同步影响，播放条不遮挡底栏内容', async ({ app, page }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    const reader = await app.openBook('yume')
    await app.usage.pretend()
    // 先开启后台播放，回书架后从预览开始听。
    await reader.playInBackground()
    await reader.back.click()
    await app.shelf.playPreview.click()
    await app.nav.settings.click()
    await expect(app.settings.page).toBeVisible()
    await expect(app.mini.bar).toBeVisible()
    // 滚动到底部确认最后一项完整避让迷你播放条
    await app.settings.displayMode.scrollIntoViewIfNeeded()
    const [lastBox, miniBox] = await Promise.all([app.settings.displayMode.boundingBox(), app.mini.bar.boundingBox()])
    expect(lastBox && miniBox && lastBox.y + lastBox.height <= miniBox.y + 1).toBe(true)

    await app.settings.section('stored').click()
    await expect(app.settings.page).toContainText(text('settings', 'phone.saved.syncNotice'))
    await expect(app.usage.rows).toHaveCount(5)
    await app.settings.back.click()
    await expect(app.settings.displayMode).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
  })

  test('手机与 iPad 分屏直接打开窄屏设置，外观靠后且预览按需展开', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await app.start('/settings')
    await expect(app.settings.displayMode).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
    await expect(app.settings.section('look')).toHaveCount(0)
    await expect(app.settings.preview).toHaveCount(0)
    await expect(app.settings.theme('system')).toHaveCount(0)
    const rows = [
      app.settings.native,
      app.settings.language,
      app.settings.section('keys'),
      app.settings.section('models'),
      app.settings.section('usage'),
      app.settings.section('account'),
      app.settings.section('stored'),
      app.settings.section('diagnostics'),
      app.settings.colors,
      app.settings.displayMode,
      app.settings.section('updates'),
    ]
    let bottom = 0
    for (const row of rows) {
      await expect(row).toBeInViewport({ ratio: 1 })
      const rect = await row.boundingBox()
      if (!rect) throw new Error('missing settings row')
      expect(rect.y).toBeGreaterThanOrEqual(bottom - 0.1)
      expect(rect.height).toBeGreaterThanOrEqual(44)
      bottom = rect.y + rect.height
    }
    await app.settings.colors.click()
    await expect(app.settings.preview).toBeVisible()
    await page.goBack()
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.colors).toBeFocused()
    await app.settings.displayMode.click()
    await expect(app.settings.theme('system')).toHaveAttribute('aria-pressed', 'true')
    await app.settings.theme('system').press('ArrowRight')
    await expect(app.settings.theme('light')).toHaveAttribute('aria-pressed', 'true')
    const paper = (mode: 'light' | 'dark') => app.settings.theme(mode).evaluate((el) => getComputedStyle(el.firstElementChild?.firstElementChild ?? el).backgroundColor)
    const light = await paper('light')
    const dark = await paper('dark')
    expect(light).not.toBe(dark)
    await app.settings.theme('dark').click()
    await expect(app.settings.theme('dark')).toHaveAttribute('aria-pressed', 'true')
    expect(await paper('light')).toBe(light)
    expect(await paper('dark')).toBe(dark)
    await page.keyboard.press('Escape')
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.displayMode).toBeFocused()
    await expect(app.settings.displayMode).toContainText(text('settings', 'dark'))
    await app.settings.native.click()
    await app.settings.language.click()
    await expect(app.settings.nativeOption('en')).toHaveCount(0)
    await expect(app.settings.languageOption('system')).toBeVisible()
    await expect(app.settings.sheet).toHaveCount(0)
    await page.goBack()
    await expect(app.settings.languageOption('system')).toHaveCount(0)
    await expect(app.settings.language).toBeFocused()
    await app.settings.colors.click()
    const handle = await app.settings.sheetHandle.boundingBox()
    if (!handle) throw new Error('missing sheet handle')
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 6)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 95)
    await page.mouse.up()
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.colors).toBeFocused()
    await app.settings.section('keys').click()
    await expect(app.settings.key('openrouter').row).toBeVisible()
    await expect(app.settings.key('deepgram').row).toBeVisible()
    await page.goBack()
    await expect(app.settings.section('keys')).toBeFocused()
  })

  test('底部面板跟着手指：没拉够回到原处，拉够了才关，再打开还在原处', async ({ app, page }) => {
    // iPad 全屏用宽屏调色器，切到分屏宽度才会显示可拖动的底部面板。
    await page.setViewportSize({ width: 390, height: 844 })
    await app.start('/settings')
    await app.settings.colors.click()
    const top = async () => Math.round((await app.settings.sheet.boundingBox())?.y ?? Number.NaN)
    const rest = await top()
    const handle = await app.settings.sheetHandle.boundingBox()
    if (!handle) throw new Error('missing sheet handle')
    const pull = async (far: number, offset = 0) => {
      // 避免 WebKit 将连续两次从同一点按下识别成双击拖选。
      const x = handle.x + handle.width / 2 + offset
      await page.mouse.move(x, handle.y + 6)
      await page.mouse.down()
      await page.mouse.move(x, handle.y + 6 + far, { steps: 5 })
      expect(await top()).toBe(rest + far)
      // 慢慢拉，只看拉了多远
      await page.waitForTimeout(250)
      await page.mouse.up()
    }
    await pull(50)
    await expect.poll(top).toBe(rest)
    await expect(app.settings.sheet).toBeVisible()
    await pull(120, 20)
    await expect(app.settings.sheet).toBeHidden()
    await app.settings.colors.click()
    await expect.poll(top).toBe(rest)
  })
})

test.describe('桌面浏览器调整窗口', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', isMobile: false, hasTouch: false })

  test('密钥提示在 599 像素直达手机页，600 像素及桌面宽度沿用快捷弹窗', async ({ app, page }) => {
    for (const width of [599, 600, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await app.start('/lookup')
      await app.lookup.ask('夏の雨上がり')
      const setup = page.getByTestId(ids.explain.settings)
      await setup.click()
      await expect(app.settings.key('openrouter').enter).toBeVisible()
      if (width < 600) {
        await expect(app.settings.dialog).toHaveCount(0)
        await expect(app.settings.page).toBeVisible()
        await page.keyboard.press('Escape')
      } else {
        await expect(app.settings.page).toHaveCount(0)
        await expect(app.settings.dialog).toBeVisible()
        await app.settings.close.click()
      }
      await expect(app.settings.root).toBeHidden()
      await expect(setup).toBeVisible()
    }
  })

  test('设置与底栏在 600 像素同步切换，不需要刷新', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await app.start()
    await app.nav.settings.click()
    await expect(app.settings.displayMode).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
    await page.setViewportSize({ width: 600, height: 844 })
    await expect(app.tabs).toBeHidden()
    await expect(app.settings.desktop).toBeVisible()
    await expect(app.settings.dialog).toHaveCount(0)
    await expect(app.settings.section('look')).toBeVisible()
    await page.setViewportSize({ width: 599, height: 844 })
    await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    await expect(app.settings.dialog).toBeHidden()
    await expect(app.settings.displayMode).toBeVisible()
  })

  test('从侧栏打开设置后缩窄，保留当前分类，再放宽后浏览器后退回到原栏目', async ({ app, page }) => {
    await page.setViewportSize({ width: 1280, height: 850 })
    await app.start('/favorites')
    await app.settings.go('models')
    await expect(app.settings.model('text')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 850 })
    await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    await expect(app.settings.aiGroup('text')).toBeVisible()
    await app.settings.back.click()
    await expect(app.settings.displayMode).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 850 })
    await expect(app.settings.desktop).toBeVisible()
    await expect(app.settings.dialog).toHaveCount(0)
    await page.goBack()
    await expect(app.favorites.root).toBeVisible()
    await expect(app.settings.root).toBeHidden()
  })
})
