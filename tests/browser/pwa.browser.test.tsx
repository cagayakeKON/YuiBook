import { expect, type Page, test } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'

type Cases = typeof import('../../apps/web/src/testing/pwaBrowser.tsx')
const run = <K extends keyof Cases>(page: Page, name: K, ...args: Parameters<Cases[K]>) =>
  page.evaluate(
    async ({ url, name, args }) => {
      const cases: Cases = await import(url)
      return (cases[name] as (...a: unknown[]) => unknown)(...args)
    },
    { url: '/src/testing/pwaBrowser.tsx', name, args },
  )

test.beforeEach(async ({ page }) => {
  await page.goto('/src/testing/browser.html')
})

test('Safari 首次导入前展开与收起步骤会保留粘贴草稿与焦点，关闭后不再反复出现', async ({ page }) => {
  await run(page, 'mountPwaSafariImport', 'first')
  const guide = page.getByTestId(ids.pwa.importGuide)
  await expect(guide).toBeVisible()
  await expect(guide).toHaveAttribute('data-state', 'first')

  // 切到粘贴正文并输入草稿，查看和收起 Safari 步骤后内容不丢失。
  await page.getByTestId(ids.import.clearFile).click()
  await page.getByTestId(ids.import.title).fill('雨の夜')
  await page.getByTestId(ids.import.text).fill('雨が降っている。')

  const stepsToggle = page.getByTestId(ids.pwa.importStepsToggle)
  await stepsToggle.click()
  await expect(page.getByTestId(ids.pwa.guideSteps)).toHaveAttribute('data-id', 'ios-safari')
  await expect(page.getByTestId(ids.pwa.guideSteps)).toContainText('添加到主屏幕')
  await expect(page.getByTestId(ids.pwa.guideSteps)).toContainText('作为网页 App 打开')

  await page.keyboard.press('Escape')
  await expect(page.getByTestId(ids.pwa.guideSteps)).toHaveCount(0)
  await expect(stepsToggle).toBeFocused()
  await expect(page.getByTestId(ids.import.dialog)).toBeVisible()
  await expect(page.getByTestId(ids.import.title)).toHaveValue('雨の夜')
  await expect(page.getByTestId(ids.import.text)).toHaveValue('雨が降っている。')

  await page.getByTestId(ids.pwa.importContinue).click()
  await expect(guide).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('yuibook.pwa.dismissedImportGuide'))).toBe('1')
})

test('Safari 已有本机资料且已登录但云端已满时，分别显示记录同步与文件上传受阻状态', async ({ page }) => {
  await run(page, 'mountPwaSafariImport', 'existingSigned')
  const guide = page.getByTestId(ids.pwa.importGuide)
  await expect(guide).toHaveAttribute('data-state', 'existing')
  await page.getByTestId(ids.pwa.importSyncToggle).click()
  await expect(page.getByTestId(ids.pwa.syncRecords)).toHaveAttribute('data-state', 'complete')
  await expect(page.getByTestId(ids.pwa.syncUploads)).toHaveAttribute('data-state', 'full')
})

test('宽屏只在设置里安装：侧栏没有邀请，原生事件只用一次，取消后回到步骤还能再装，appinstalled 后隐藏，离线状态保持独立', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 })
  await run(page, 'mountPwaRailAndSettings', 'desktop')
  const rail = page.getByTestId(ids.app.rail)
  const gear = page.getByTestId(ids.app.settings)
  const install = page.getByTestId(ids.pwa.installButton)
  const howTo = page.getByTestId(ids.pwa.howToButton)
  const offline = page.getByTestId(ids.pwa.offlineStatus)

  // 能直接安装时，展开和收窄的侧栏里也都只有导航和导入。
  await run(page, 'fireInstallPrompt', 'dismissed')
  const buttons = rail.getByRole('button')
  await expect(gear).toBeVisible()
  await expect(buttons).toHaveCount(2)
  for (const id of [ids.app.slim, ids.app.settings, ids.app.import]) await expect(rail.getByTestId(id)).toBeVisible()
  await run(page, 'collapseRail')
  await expect(buttons).toHaveCount(2)

  await gear.click()
  const look = page.getByTestId(ids.settings.section).and(page.locator('[data-id="look"]'))
  await expect(look).toHaveAttribute('aria-current', 'true')
  await expect(install).toHaveCount(0)
  await expect(offline).toHaveCount(0)
  await page.getByTestId(ids.settings.section).and(page.locator('[data-id="stored"]')).click()
  await page.getByTestId(ids.pwa.settingsRow).click()
  await install.click()
  await expect(install).toHaveCount(0)
  await expect(howTo).toBeVisible()
  await howTo.click()
  await expect(page.getByTestId(ids.pwa.guideSteps)).toBeVisible()

  // 按 Esc 先收起步骤，焦点留在按钮上，设置不关。
  await page.keyboard.press('Escape')
  await expect(page.getByTestId(ids.pwa.guideSteps)).toHaveCount(0)
  await expect(howTo).toBeFocused()

  await expect(offline).toHaveAttribute('data-state', 'failed')
  await expect(page.getByTestId(ids.pwa.updateNotice)).toBeVisible()
  await page.getByTestId(ids.pwa.offlineRetry).click()
  await expect(offline).toHaveAttribute('data-state', 'ready')

  // 浏览器再给一次机会，还能装；装好以后两个按钮都收起来，离线状态还在。
  await run(page, 'fireInstallPrompt', 'accepted')
  await install.click()
  await run(page, 'fireAppInstalled')
  await expect(install).toHaveCount(0)
  await expect(howTo).toHaveCount(0)
  await expect(offline).toHaveAttribute('data-state', 'ready')

  await page.getByTestId(ids.app.navShelf).click()
  await expect(page.getByTestId(ids.settings.page)).toBeHidden()
  await expect(buttons).toHaveCount(2)
})

test('360px 窄屏安装入口收进已存内容，按 Esc 返回并恢复焦点', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await run(page, 'mountPwaRailAndSettings', 'phone')
  const row = page.getByTestId(ids.pwa.settingsRow)
  await expect(row).toHaveCount(0)
  await page.getByTestId(ids.settings.section).and(page.locator('[data-id="stored"]')).click()
  await expect(row).toBeVisible()
  await row.click()
  await expect(page.getByTestId(ids.pwa.guideSteps)).toBeVisible()
  await expect(page.getByTestId(ids.pwa.offlineStatus)).toHaveAttribute('data-state', 'failed')
  await page.keyboard.press('Escape')
  await expect(row).toBeVisible()
  await expect(row).toBeFocused()
})

test('独立应用全新示例书架显示可收起的账号登录提示，普通浏览器标签页不显示', async ({ page }) => {
  await run(page, 'mountPwaStandaloneHint', false)
  await expect(page.getByTestId(ids.pwa.standaloneHint)).toHaveCount(0)

  await run(page, 'mountPwaStandaloneHint', true)
  const hint = page.getByTestId(ids.pwa.standaloneHint)
  await expect(hint).toBeVisible()
  await page.getByTestId(ids.pwa.standaloneSignIn).click()
  await expect(page.getByTestId(ids.account.dialog)).toBeVisible()
  await page.getByTestId(ids.account.cancel).click()

  await page.getByTestId(ids.pwa.standaloneDismiss).click()
  await expect(hint).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('yuibook.pwa.dismissedStandaloneHint'))).toBe('1')
})
