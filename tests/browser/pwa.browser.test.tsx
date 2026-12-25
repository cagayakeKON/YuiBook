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

test('桌面侧栏安装按钮支持收起态提示、一次消费原生事件、取消后回退与 appinstalled 隐藏，离线状态保持独立', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 })
  await run(page, 'mountPwaRailAndSettings', 'desktop')
  const railInstall = page.getByTestId(ids.pwa.railInstall)
  await expect(railInstall).toBeVisible()
  await expect(railInstall).toHaveAttribute('data-state', 'guide')

  await run(page, 'collapseRail')
  await expect(railInstall).toHaveAttribute('title', /.+/)
  await expect(railInstall).toHaveAccessibleName(/.+/)

  await run(page, 'fireInstallPrompt', 'dismissed')
  await expect(railInstall).toHaveAttribute('data-state', 'prompt')
  await railInstall.click()
  await expect(railInstall).toHaveAttribute('data-state', 'guide')

  // 打开安装帮助窗口验证离线准备失败重试和更新提示。
  await railInstall.click()
  await expect(page.getByTestId(ids.pwa.dialog)).toBeVisible()
  await expect(page.getByTestId(ids.pwa.offlineStatus)).toHaveAttribute('data-state', 'failed')
  await expect(page.getByTestId(ids.pwa.updateNotice)).toBeVisible()
  await page.getByTestId(ids.pwa.offlineRetry).click()
  await expect(page.getByTestId(ids.pwa.offlineStatus)).toHaveAttribute('data-state', 'ready')
  await page.getByTestId(ids.pwa.dialogClose).click()

  await run(page, 'fireAppInstalled')
  await expect(railInstall).toHaveCount(0)
})

test('360px 窄屏设置首页在外观和语言下方显示单行入口，按 Esc 返回并恢复焦点', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await run(page, 'mountPwaRailAndSettings', 'phone')
  const row = page.getByTestId(ids.pwa.settingsRow)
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
