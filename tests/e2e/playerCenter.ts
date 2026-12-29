import { lyrics, recording } from '../files/recording.ts'
import { expect, test } from './test.ts'

export function checkPlayerCenter() {
  test('长录音的时间轴和播放键在阅读区域居中', async ({ app, page }, info) => {
    const reader = await app.openBook('rasho')
    await reader.openSound()
    await reader.sound.upload.click()
    await app.recording.sound.setInputFiles(recording('long.m4b', 'duration=25800'))
    const lrc = lyrics()
    const marks = ['00:00', '47:43', '101:00', '183:00', '294:00', '410:00']
    lrc.buffer = Buffer.from(lrc.buffer.toString().replace(/00:\d+\.00/g, () => marks.shift() ?? ''))
    await app.recording.lyrics.setInputFiles(lrc)
    await app.recording.submit.click()
    await expect(app.recording.dialog).toBeHidden()
    await app.reopen()
    await reader.toggleSound()
    const { toggle, rail, total, bar } = reader.sound
    await expect(total).toHaveText('7:10:00')
    await reader.sound.next.click()
    await expect(reader.sound.clock).toHaveText(/^47:4[3-9]$/)
    await page.evaluate(() => document.fonts.ready.then(() => true))
    const mid = async (loc: typeof toggle) =>
      loc.evaluate((e) => {
        const r = e.getBoundingClientRect()
        return r.left + r.width / 2
      })
    const check = async () => {
      const x = await mid(bar)
      expect(Math.abs(x - (page.viewportSize()?.width ?? 0) / 2)).toBeLessThan(0.51)
      expect(Math.abs((await mid(toggle)) - x)).toBeLessThan(0.51)
      expect(Math.abs((await mid(rail)) - x)).toBeLessThan(0.51)
    }
    await check()
    await toggle.click()
    await expect(bar).toHaveAttribute('data-state', 'paused')
    await check()
    await page.mouse.move(0, 0)
    await page.screenshot({ path: info.outputPath('layout.png'), animations: 'disabled', scale: 'css' })
    if (info.project.name === 'ipad') {
      await page.setViewportSize({ width: 820, height: 1180 })
      await expect(bar).toHaveAttribute('data-tall', '')
      await check()
      await page.screenshot({ path: info.outputPath('portrait.png'), animations: 'disabled', scale: 'css' })
    }
  })
}
