/**
 * 模块 1 & 2 E2E：离线阅读、系统返回键（含根页退后台再恢复）、强停重开续播、
 * 前台与按 Home 后 Media3 YuiBookPlaybackService 存活、后台进度前进、
 * 锁屏/媒体键切下一句/上一句/暂停、倍速/单句循环/跟读与进度持久化。
 */
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, coldStart, ensureSerial, mainActivity, pkg } from './helper.mjs'

const serviceRunning = () => adb('dumpsys', 'activity', 'services', pkg).includes('YuiBookPlaybackService')
const mediaSessionActive = () => adb('dumpsys', 'media_session').includes(pkg)

async function readAndBackFlow() {
  const { device, page, by } = await coldStart()
  try {
    await by(ids.shelf.read).click()
    const reader = by(ids.reader.page)
    await expect(reader).toHaveAttribute('data-id', 'yume', { timeout: 20000 })
    const target = 'c001-0012'
    const sentence = by(ids.reader.sentence)
      .and(page.locator(`[data-id="${target}"]`))
      .last()
    const word = sentence.getByTestId(ids.reader.word).and(page.locator('[data-id="0"]'))
    await word.waitFor({ state: 'attached' })
    await word.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(word).toBeInViewport({ ratio: 0.9 })
    const text = await sentence.evaluate((el) => {
      const c = el.cloneNode(true)
      for (const rt of c.querySelectorAll('rt')) rt.remove()
      return c.textContent.trim()
    })

    await word.click()
    await expect(by(ids.reader.actions)).toBeVisible()
    await by(ids.reader.explain).click()
    await expect(by(ids.reader.analysis)).toHaveAttribute('data-id', target, { timeout: 15000 })

    // 第 1 次返回：关闭详解面板，留在阅读页
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.reader.analysis)).toBeHidden()
    await expect(reader).toBeVisible()

    // 第 2 次返回：退回书架并核对阅读进度
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text, { timeout: 15000 })

    // 第 3 次返回（根页面）：退到后台（minimizeApp），再拉回前台状态完好
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await new Promise((r) => setTimeout(r, 800))
    adb('am', 'start', '-W', '-n', mainActivity)
    await expect(by(ids.shelf.openBook)).toHaveAttribute('data-id', 'yume', { timeout: 15000 })
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text)
    console.log('PASS  离线阅读第 12 句详解、三次系统返回（含根页退后台恢复）')
    return { text, target }
  } finally {
    await device.close()
  }
}

async function backgroundPlaybackAndMediaKeys({ text, target }) {
  const { device, page, by } = await coldStart()
  try {
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text, { timeout: 15000 })
    await by(ids.shelf.play).click()
    await expect(by(ids.reader.page)).toHaveAttribute('data-playback', 'playing', { timeout: 20000 })
    await expect(by(ids.reader.sentence).and(page.locator('[data-on=true]')).last()).toHaveAttribute('data-id', target)
    console.log('PASS  强停重开后书架高亮与续播均在第 12 句')

    await expect.poll(serviceRunning, { timeout: 8000 }).toBe(true)
    await expect.poll(mediaSessionActive, { timeout: 8000 }).toBe(true)
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).bookId, { timeout: 8000 }).toBe('yume')

    const beforeBg = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(beforeBg.active).toBe(true)

    // 按 Home 切后台持续播放 2.5 秒，验证后台进度真实前进
    adb('input', 'keyevent', 'KEYCODE_HOME')
    await new Promise((r) => setTimeout(r, 2500))
    await expect.poll(serviceRunning, { timeout: 8000 }).toBe(true)
    await expect.poll(mediaSessionActive, { timeout: 8000 }).toBe(true)
    const afterBg = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(afterBg.position).toBeGreaterThan(beforeBg.position + 0.5)
    console.log(`PASS  按 Home 切后台后 Media3 持续播放前进 (${beforeBg.position.toFixed(2)}s -> ${afterBg.position.toFixed(2)}s)`)

    // 媒体键下一句 / 上一句控制
    const idxBeforeNext = afterBg.sentenceIndex
    adb('input', 'keyevent', 'KEYCODE_MEDIA_NEXT')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).sentenceIndex, { timeout: 6000 }).toBe(idxBeforeNext + 1)

    adb('input', 'keyevent', 'KEYCODE_MEDIA_PREVIOUS')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).sentenceIndex, { timeout: 6000 }).toBe(idxBeforeNext)
    console.log('PASS  后台媒体键 KEYCODE_MEDIA_NEXT / PREVIOUS 精确切句')

    // 倍速、单句循环、跟读配置校验
    await page.evaluate(async () => {
      await window.Capacitor.Plugins.YuiBookPlayer.setSpeed({ rate: 1.5 })
      await window.Capacitor.Plugins.YuiBookPlayer.setRepeat({ mode: 'sentence' })
      await window.Capacitor.Plugins.YuiBookPlayer.setGap({ on: true })
    })
    const optsState = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(optsState.speed).toBeCloseTo(1.5, 1)
    expect(optsState.repeat).toBe('sentence')
    expect(optsState.gap).toBe(true)

    // 媒体暂停并核对进度已持久化
    adb('input', 'keyevent', 'KEYCODE_MEDIA_PAUSE')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).playing, { timeout: 6000 }).toBe(false)
    const pending = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getPendingProgress({ space: '' }))
    expect(pending.has).toBe(true)
    expect(pending.bookId).toBe('yume')
    console.log(`PASS  媒体暂停与进度持久化生效 (${pending.sentenceId})`)
  } finally {
    await device.close()
  }
}

async function main() {
  ensureSerial()
  await backgroundPlaybackAndMediaKeys(await readAndBackFlow())
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
