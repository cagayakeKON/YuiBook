import { expect, type Locator, type Page, test } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'

type Cases = typeof import('../../apps/web/src/testing/railBrowser.tsx')
const run = <K extends keyof Cases>(page: Page, name: K, ...args: Parameters<Cases[K]>) =>
  page.evaluate(
    async ({ url, name, args }) => {
      const cases: Cases = await import(url)
      return (cases[name] as (...a: unknown[]) => unknown)(...args)
    },
    { url: '/src/testing/railBrowser.tsx', name, args },
  )
const NAV = [ids.app.navShelf, ids.app.navFavorites, ids.app.navLookup, ids.app.settings]
const LANGS = ['zh-Hans', 'en'] as const

/** 一行里看得到的图标、文字和按钮在哪里 */
const measure = (row: Locator) =>
  row.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const icon = el.querySelector('svg')?.getBoundingClientRect()
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const texts: DOMRect[] = []
    while (words.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(words.currentNode)
      for (const rect of range.getClientRects()) if (rect.width && rect.height) texts.push(rect)
    }
    // 同一行的中文、英文和数字可能使用不同字体，中心线有像素差。按实际字框是否重叠分行。
    let lines = 0
    let bottom = -Infinity
    for (const rect of [...texts].sort((a, b) => a.top - b.top)) {
      if (rect.top >= bottom) {
        lines++
        bottom = rect.bottom
      } else bottom = Math.min(bottom, rect.bottom)
    }
    return {
      left: box.left,
      right: box.right,
      top: box.top,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
      radius: getComputedStyle(el).borderRadius,
      icon: icon ? icon.left + icon.width / 2 : 0,
      text: Math.min(...texts.map((t) => t.left)),
      textEnd: Math.max(...texts.map((t) => t.right)),
      textCenter: texts[0] ? texts[0].left + texts[0].width / 2 : 0,
      lines,
    }
  })

test.beforeEach(async ({ page }) => {
  await page.goto('/src/testing/browser.html')
})

for (const lang of LANGS) {
  test(`展开的侧栏：四项导航、任务和导入对齐在同两条竖线上（${lang}）`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await run(page, 'mountRail', lang)
    await run(page, 'setJob', 'running')
    const rail = page.getByTestId(ids.app.rail)
    await expect(rail).toHaveCSS('width', '256px')
    const rows = await Promise.all([...NAV, ids.jobs.open, ids.app.import].map((id) => measure(rail.getByTestId(id))))
    for (const row of rows) {
      expect(row.icon).toBeCloseTo(40, 0)
      // 字形左边自己有一点空，差不到两个像素
      expect(Math.abs(row.text - 66)).toBeLessThan(2)
      expect(row.height).toBe(48)
      expect(row.left).toBe(12)
      expect(row.right).toBe(244)
      expect(row.lines).toBe(1)
    }
    // 四项一样的间隔，依次是书架、收藏、查询、设置
    const gaps = rows.slice(1, 4).map((row, i) => row.top - (rows[i]?.bottom ?? 0))
    expect(new Set(gaps).size).toBe(1)
    expect(rows[5]?.radius).toBe('24px')
    // 任务紧挨着导入，导入在最下面
    expect(rows[5]?.top).toBeGreaterThanOrEqual(rows[4]?.bottom ?? 0)
    expect(rows[5]?.bottom).toBe(888)
    expect(await rail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  })

  test(`收窄和平板的侧栏：图标和字都居中，矮的窗口里也点得到（${lang}）`, async ({ page }) => {
    await run(page, 'mountRail', lang)
    await run(page, 'setJob', 'failed')
    const rail = page.getByTestId(ids.app.rail)
    for (const [width, height, size] of [
      [1440, 900, 104],
      [820, 1180, 88],
      [1280, 480, 104],
      [1024, 420, 88],
    ] as const) {
      await page.setViewportSize({ width, height })
      if (width >= 1240 && (await rail.getAttribute('data-wide')) !== null) await page.getByTestId(ids.app.slim).click()
      if (width >= 1240 && height > 560) await expect(page.getByTestId(ids.app.slim)).toBeVisible()
      await expect(rail).toHaveCSS('width', `${size}px`)
      const rows = await Promise.all([...NAV, ids.app.import].map((id) => measure(rail.getByTestId(id))))
      for (const row of rows) {
        expect(Math.abs(row.icon - size / 2)).toBeLessThan(1)
        expect(Math.abs(row.textCenter - size / 2)).toBeLessThan(1)
        expect(row.text).toBeGreaterThanOrEqual(0)
        expect(row.textEnd).toBeLessThanOrEqual(size)
        expect(row.width).toBeGreaterThanOrEqual(48)
        expect(row.height).toBeGreaterThanOrEqual(48)
        expect(row.lines).toBe(1)
      }
      const jobs = await measure(rail.getByTestId(ids.jobs.open))
      expect(Math.abs((jobs.left + jobs.right) / 2 - size / 2)).toBeLessThan(1)
      expect(jobs.top).toBeGreaterThanOrEqual(rows[3]?.bottom ?? 0)
      expect(rows[4]?.top).toBeGreaterThanOrEqual(jobs.bottom)
      for (const id of [...NAV, ids.jobs.open, ids.app.import]) await expect(rail.getByTestId(id)).toBeInViewport({ ratio: 1 })
      expect(await rail.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
    }
  })
}

test('599、600、1239、1240 像素上换成对应的导航', async ({ page }) => {
  await run(page, 'mountRail', 'zh-Hans')
  const rail = page.getByTestId(ids.app.rail)
  const tabs = page.getByTestId(ids.app.tabs)
  for (const [width, size] of [
    [599, 0],
    [600, 88],
    [1239, 88],
    [1240, 256],
    [1239, 88],
    [599, 0],
  ] as const) {
    await page.setViewportSize({ width, height: 844 })
    if (size) {
      await expect(rail).toHaveCSS('width', `${size}px`)
      await expect(tabs).toBeHidden()
    } else {
      await expect(rail).toBeHidden()
      await expect(tabs).toBeVisible()
    }
  }
})

test('设置和收藏同级，键盘切换分类，缩窄再展开保留当前日志页', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await run(page, 'mountRail', 'zh-Hans')
  const rail = page.getByTestId(ids.app.rail)
  const gear = rail.getByTestId(ids.app.settings)
  const favorites = rail.getByTestId(ids.app.navFavorites)
  await expect(favorites).toHaveAttribute('aria-current', 'page')
  await expect(gear).toHaveAttribute('href', '/settings')
  await gear.press('Enter')
  await expect(gear).toHaveAttribute('aria-current', 'page')
  await expect(favorites).not.toHaveAttribute('aria-current')
  await expect(page.getByTestId(ids.settings.page)).toBeVisible()
  await expect(page.getByTestId(ids.settings.dialog)).toHaveCount(0)
  const sections = page.getByTestId(ids.settings.section)
  await expect(sections).toHaveCount(7)
  await sections.and(page.locator('[data-id="look"]')).press('End')
  const updates = sections.and(page.locator('[data-id="updates"]'))
  await expect(updates).toHaveAttribute('aria-current', 'true')
  await expect(page.getByTestId(ids.pwa.updatePanel)).toBeVisible()
  await updates.press('ArrowLeft')
  for (const width of [1440, 599, 600, 1240]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.getByTestId(ids.settings.logConsole)).toBeVisible()
    if (width >= 600) await expect(sections.and(page.locator('[data-id="diagnostics"]'))).toHaveAttribute('aria-current', 'true')
  }
  await gear.click()
  await expect(page.getByTestId(ids.settings.preview)).toBeVisible()
  await favorites.click()
  await expect(page.getByTestId(ids.settings.page)).toBeHidden()
  await expect(favorites).toHaveAttribute('aria-current', 'page')
})

test('账号和同步有事才在齿轮上出现红点，说得出原因，从设置的账号能走到；平常断网不提醒', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await run(page, 'mountRail', 'en')
  const rail = page.getByTestId(ids.app.rail)
  const gear = rail.getByTestId(ids.app.settings)
  for (const quiet of ['none', 'offline'] as const) {
    await run(page, 'setTrouble', quiet)
    await expect(gear).not.toHaveAttribute('data-alert')
    await expect(gear).toHaveAccessibleName('Settings')
  }
  for (const [kind, reason] of [
    ['expired', 'Sign in again'],
    ['full', 'Cloud space is full'],
    ['failed', 'Sync failed'],
  ] as const) {
    await run(page, 'setTrouble', kind)
    await expect(gear).toHaveAttribute('data-alert', '')
    await expect(gear).toHaveAccessibleName(`Settings · ${reason}`)
    // 四个栏目都用链接，收窄和导入保留为按钮。
    await expect(rail.getByRole('button')).toHaveCount(2)
    await gear.click()
    const account = page.getByTestId(ids.settings.section).and(page.locator('[data-id="account"]'))
    await expect(account).toContainText(reason)
    await rail.getByTestId(ids.app.navFavorites).click()
    await expect(page.getByTestId(ids.settings.page)).toBeHidden()
  }
})
