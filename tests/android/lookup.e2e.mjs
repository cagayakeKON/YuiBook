/** 在专用模拟器、独立 E2E 包内实测 Android 系统照片选择器和软键盘。 */
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, adbHost, coldStart, ensureSerial, finishPicking, pkg, resumed, rootDir, tapSystem } from './helper.mjs'

ensureSerial()
const photo = '/sdcard/Pictures/YuiBookE2eLookup.jpg'
const id = ids.lookup
const { device, page, by } = await coldStart({ clearData: true })

function scan() {
  adb('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${photo}`)
}

async function choose() {
  await by(id.image).click()
  await expect.poll(resumed, { timeout: 12000 }).toMatch(/photopicker/i)
}

try {
  adbHost('push', join(rootDir, 'apps/web/src/features/lookup/notice.jpg'), photo)
  scan()
  await by(ids.app.navLookup).filter({ visible: true }).click()
  await expect(by(id.input)).toBeVisible()
  await expect(by(id.file)).toHaveCount(0)
  await expect(by(id.home)).not.toContainText('名残')
  await choose()
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect.poll(resumed).toContain(pkg)
  await expect(by(id.imagePreview)).toHaveCount(0)
  await choose()
  await tapSystem(/resource-id="[^"]*:id\/icon_thumbnail"|content-desc="Photo taken[^"]*"/, { message: '选图界面里应有刚放进去的照片' })
  await finishPicking()
  await expect(by(id.imageConfirm)).toBeEnabled({ timeout: 12000 })
  await expect
    .poll(() =>
      by(id.imagePreview)
        .locator('img')
        .evaluate((i) => i.naturalWidth),
    )
    .toBeGreaterThan(0)
  await expect(by(id.history)).toHaveCount(0)
  if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, 'android-photo.png'), scale: 'css' })
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect(by(id.imagePreview)).toHaveCount(0)
  await expect(by(id.home)).toBeVisible()
  await expect(by(id.history)).toHaveCount(0)
  await by(id.input).click()
  const keyboard = () => page.evaluate(() => document.documentElement.dataset.keyboard ?? '')
  await expect.poll(keyboard).toBe('open')
  await by(id.input).fill('reading')
  await expect(by(id.matchAsk)).toBeInViewport()
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect.poll(keyboard).toBe('')
  await expect(by(id.input)).toHaveValue('reading')
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect(by(id.input)).toHaveValue('')
  await expect(by(id.home)).toBeVisible()
  await by(id.input).fill('瓜実顔')
  await by(id.submit).click()
  await expect(by(id.result)).toHaveAttribute('data-id', '瓜実顔')
  await expect(by(id.save)).toBeVisible()
  await expect(by(ids.favorites.detailTranslation)).toBeVisible()
  await expect.poll(keyboard).toBe('')
  if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, 'android-word.png'), scale: 'css' })
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect(by(id.input)).toHaveValue('瓜実顔')
  await expect(by(id.history)).toHaveCount(1)
  console.log('Android 查询系统选图、取消、预览、真实软键盘与逐层返回通过')
} finally {
  adb('rm', '-f', photo)
  scan()
  await device.close()
}
