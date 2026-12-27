/** 只在隔离的测试包里验证手机设置。面板要响应系统返回，输入法不能挡住密钥操作。 */
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, coldStart, ensureSerial } from './helper.mjs'

ensureSerial()
const { device, page, by } = await coldStart({ clearData: true })
const id = ids.settings
const item = (testId, key) => by(testId).and(page.locator(`[data-id="${key}"]`))
const section = (key) => item(id.section, key)
const back = () => adb('input', 'keyevent', 'KEYCODE_BACK')
const capture = async (name) => {
  if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, `android-settings-${name}.png`), scale: 'css' })
}

try {
  await by(ids.app.tabs).getByTestId(ids.app.settings).click()
  await expect(by(id.page)).toBeVisible()
  await expect(section('keys')).toHaveCount(1)
  await expect(by(id.preview)).toHaveCount(0)
  await expect(by(id.nativeLanguage)).toBeInViewport()
  await capture('home')
  for (const trigger of [id.nativeLanguage, id.language, id.colors, id.displayMode]) {
    await by(trigger).click()
    await expect(by(id.sheet)).toBeVisible()
    if (trigger === id.colors) {
      await item(id.themeColor, 'forest').click()
      await expect(item(id.themeColor, 'forest')).toHaveAttribute('aria-checked', 'true')
      await expect(by(id.themeColorCustom)).toBeInViewport()
    }
    if (trigger === id.displayMode) {
      await item(id.theme, 'dark').click()
      await expect(item(id.theme, 'dark')).toHaveAttribute('aria-pressed', 'true')
      await capture('mode')
    }
    back()
    await expect(by(id.sheet)).toBeHidden()
    await expect(by(trigger)).toBeFocused()
    await expect(by(trigger)).toBeInViewport()
  }
  await capture('dark')
  await section('models').click()
  await expect(item(id.aiGroup, 'text')).toBeVisible()
  await expect(section('keys')).toHaveCount(0)
  await expect(by(id.aiProvider)).toBeVisible()
  await item(id.aiGroup, 'align').click()
  await expect(item(id.model, 'hear')).toBeInViewport()
  await item(id.model, 'hear').click()
  await expect(by(id.sheet)).toBeVisible()
  back()
  await expect(by(id.sheet)).toBeHidden()
  await expect(item(id.model, 'hear')).toBeFocused()
  await capture('models')
  await by(id.aiUsage).click()
  await expect(by(id.usageEmpty)).toBeVisible()
  back()
  await expect(by(id.aiUsage)).toBeFocused()
  back()
  await expect(section('models')).toBeFocused()
  for (const [key, target] of [
    ['usage', id.usageEmpty],
    ['account', ids.account.signIn],
    ['stored', id.storedEmpty],
    ['diagnostics', id.logSummary],
  ]) {
    await section(key).click()
    await expect(by(target)).toBeInViewport()
    await expect(by(id.back)).toBeInViewport()
    await expect(by(ids.app.tabs)).toBeInViewport()
    if (key === 'diagnostics') {
      await expect(by(id.logConsole)).toBeInViewport()
      await expect(by(ids.app.logCopy)).toBeInViewport()
      await item(id.logLevel, 'warning').click()
      await expect(item(id.logLevel, 'warning')).toHaveAttribute('aria-pressed', 'true')
      await item(id.logLevel, 'info').click()
    }
    await capture(key)
    back()
    await expect(section(key)).toBeFocused()
  }
  await section('keys').click()
  await expect(by(id.key)).toHaveCount(2)
  const keyboard = () => page.evaluate(() => document.documentElement.dataset.keyboard ?? '')
  for (const provider of ['openrouter', 'deepgram']) {
    await item(id.keyEnter, provider).click()
    await by(id.keyInput).click()
    await expect.poll(keyboard).toBe('open')
    await expect(by(id.keyInput)).toBeInViewport({ ratio: 0.95 })
    await expect(by(id.keyConnect)).toBeInViewport({ ratio: 0.95 })
    await capture(provider)
    back()
    await expect.poll(keyboard).not.toBe('open')
    await expect(by(id.keyInput)).toBeVisible()
    if (provider === 'openrouter') await item(id.keyEnter, provider).click()
  }
  back()
  await expect(section('keys')).toBeFocused()
  await by(id.colors).click()
  await expect(item(id.themeColor, 'forest')).toHaveAttribute('aria-checked', 'true')
  await item(id.themeColor, 'book').click()
  await by(id.sheetClose).click()
  await by(id.displayMode).click()
  await item(id.theme, 'system').click()
  await by(id.sheetClose).click()
  console.log('PASS  手机设置六个二级页、四个选择面板、系统返回、配色和两家服务的密钥输入')
} finally {
  await device.close()
}
