/** 只供隔离模拟器。选取本次推送的示例封面，验证真实系统选择器到 WebView 的往返。 */
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, adbHost, coldStart, ensureSerial, finishPicking, pkg, rootDir } from './helper.mjs'

const fixture = 'YuiBook-E2E-' + Date.now() + '.webp'
const path = '/sdcard/Pictures/' + fixture
const focus = () =>
  adb('dumpsys', 'window')
    .split('\n')
    .find((s) => s.includes('mCurrentFocus=')) ?? ''
const media = () =>
  adb('content', 'query', '--uri', 'content://media/external/images/media', '--projection', '_display_name')
    .split('\n')
    .filter((s) => s.includes('_display_name='))
const onlyFixture = () => {
  const files = media()
  return files.length === 1 && files[0].endsWith('=' + fixture)
}
const scan = () => adb('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file://' + path)
async function main() {
  ensureSerial()
  if (media().length) throw new Error('请使用照片库为空的独立模拟器')
  const { device, by, page } = await coldStart({ clearData: true })
  try {
    await by(ids.app.tabs).getByTestId(ids.app.navLookup).click()
    const select = by(ids.lookup.image),
      preview = by(ids.lookup.imagePreview)
    const picker = async () => {
      await select.click()
      await expect.poll(focus, { timeout: 30000 }).toMatch(/PhotoPicker|photopicker|DocumentsActivity/)
    }
    await picker()
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect.poll(focus, { timeout: 15000 }).toContain(pkg)
    await expect(select).toBeEnabled()
    await expect(preview).toHaveCount(0)
    await expect(by(ids.lookup.history)).toHaveCount(0)
    console.log('PASS  系统选图取消后返回查询，不新增历史')
    adbHost('push', join(rootDir, 'apps/web/src/data/content/samples/yume/cover.webp'), path)
    scan()
    await expect.poll(() => onlyFixture(), { timeout: 15000 }).toBe(true)
    const choose = async () => {
      await picker()
      // 系统照片选择器在不同 Android 版本不提供稳定的控件编号。仅空白测试设备上，
      // 从屏幕中查找唯一测试封面的红日，避免依赖特定屏幕尺寸或文案。
      const cover = async () => {
        const encoded = adb('screencap -p | base64 -w 0')
        return page.evaluate(async (data) => {
          const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' })
          const image = await createImageBitmap(blob)
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext('2d')
          ctx.drawImage(image, 0, 0)
          image.close()
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          let x = 0,
            y = 0,
            count = 0
          for (let j = Math.floor(canvas.height / 4); j < canvas.height; j += 2)
            for (let i = 0; i < canvas.width / 2; i += 2) {
              const p = 4 * (j * canvas.width + i)
              if (pixels[p] > 190 && pixels[p + 1] < 95 && pixels[p + 2] < 105) {
                x += i
                y += j
                count++
              }
            }
          return count > 80 ? [Math.round(x / count), Math.round(y / count)] : null
        }, encoded)
      }
      let point
      await expect
        .poll(
          async () => {
            point = await cover()
            return !!point
          },
          { timeout: 30000 },
        )
        .toBe(true)
      if (!point || !onlyFixture() || !/PhotoPicker|photopicker/.test(focus())) throw new Error('未找到本轮测试图片')
      adb('input', 'tap', ...point.map(String))
      await finishPicking()
      await expect(preview).toBeVisible({ timeout: 20000 })
      await expect(by(ids.lookup.imageConfirm)).toBeEnabled()
      await expect(by(ids.lookup.history)).toHaveCount(0)
    }
    await choose()
    await by(ids.lookup.imageCancel).click()
    await expect(preview).toBeHidden()
    await expect(by(ids.lookup.history)).toHaveCount(0)
    console.log('PASS  系统照片传入预览，取消不写历史')
    await choose()
    await by(ids.lookup.imageConfirm).click()
    await expect(preview).toBeHidden()
    await expect(by(ids.lookup.error)).toBeVisible()
    await expect(by(ids.lookup.history)).toHaveCount(0)
    console.log('PASS  再选同图确认后无密钥提示，未产生查询记录')
  } finally {
    adb('rm', '-f', path)
    scan()
    await device.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
