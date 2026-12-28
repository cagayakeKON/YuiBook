import { join } from 'node:path'
import { ids } from '@yuibook/web/src/testids.ts'
import { GOOD } from '../../fakes/services.ts'
import { expect, test } from '../test.ts'

test('桌面 AI 服务开关控制收藏详情自动补充，列表不预取', async ({ app, page, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const toggle = page.getByTestId(ids.settings.autoWordStudy)
  // 先像用户一样关设置、回到收藏，再重载核对持久化。直接 goto 会中断刚发出的本机写入。
  const reopenFavorites = async () => {
    await app.settings.dismiss()
    await app.nav.favorites.click()
    await expect(app.favorites.item('判然')).toBeVisible()
    await app.start('/favorites')
  }
  await app.settings.go('models')
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await reopenFavorites()
  await app.favorites.open('判然')
  await expect(page.getByTestId(ids.favorites.wordLoad)).toBeVisible()
  expect(services.chats).toHaveLength(0)
  await app.favorites.leave()
  await app.settings.go('models')
  await toggle.click()
  await expect(toggle).toBeChecked()
  await reopenFavorites()
  await expect(app.favorites.item('判然')).toBeVisible()
  expect(services.chats).toHaveLength(0)
  await app.favorites.open('判然')
  await expect(app.favorites.detail.extra).toContainText('判然的第一种意思')
  await expect(page.getByTestId(ids.favorites.wordLoad)).toHaveCount(0)
  expect(services.chats).toHaveLength(1)
})

test('桌面收藏遮义时，不同宽度和缺少标签的词条共用同一列灰条，单条揭晓不挤动原句', async ({ app, page }) => {
  await app.start('/favorites')
  const f = app.favorites
  await f.columns(1)
  const own = 'sorafold'
  await f.add.click()
  await f.edit.text.fill(own)
  await f.edit.meaning.fill('自己填写的较长释义，窄窗口中会占据两行')
  await f.edit.extras.click()
  await f.edit.example.fill('The sorafold opened.')
  await f.edit.save.click()
  const words = [own, '瓜実顔', '判然', '涙']
  const tags = (word: string) => f.item(word).getByTestId(ids.word.tags)
  await expect(tags(own)).toHaveCount(0)
  await expect(tags('瓜実顔')).toContainText('0·4')
  await f.conceal.click()
  await expect(f.reveal(own)).toHaveCSS('color', 'rgba(0, 0, 0, 0)')
  const measure = (word: string) =>
    f.reveal(word).evaluate((button) => {
      const row = button.closest('[data-kind="word"]')
      if (!row) throw Error('缺少单词行')
      const box = button.getBoundingClientRect()
      const bar = getComputedStyle(button, '::before')
      const tag = row.querySelector('[data-tinted]')?.getBoundingClientRect()
      const quote = row.querySelector('.context')?.getBoundingClientRect()
      const bounds = row.getBoundingClientRect()
      const center = bounds.top + bounds.height / 2
      return {
        left: box.left + Number.parseFloat(bar.left),
        inset: box.left - bounds.left,
        width: Number.parseFloat(bar.width),
        height: Number.parseFloat(bar.height),
        offset: box.top + Number.parseFloat(bar.top) + Number.parseFloat(bar.marginTop) + Number.parseFloat(bar.height) / 2 - center,
        tag: tag && { left: tag.left, right: tag.right, width: tag.width, offset: tag.top + tag.height / 2 - center },
        quote: quote?.left,
      }
    })
  const aligned = (values: number[]) => expect(Math.max(...values) - Math.min(...values), JSON.stringify(values)).toBeLessThan(1)
  for (const width of [1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    const rows = await Promise.all(words.map(measure))
    if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, 'desktop', `conceal-${width}.png`), animations: 'disabled', scale: 'css' })
    const labels = rows.flatMap((r) => (r.tag ? [r.tag] : []))
    expect(new Set(labels.map((tag) => tag.width)).size).toBe(3)
    aligned(labels.map((tag) => tag.left))
    aligned(rows.map((r) => r.left))
    aligned(rows.map((r) => r.width))
    aligned(rows.map((r) => r.height))
    aligned(rows.map((r) => r.quote ?? Number.NaN))
    for (const r of rows) {
      expect(Math.abs(r.offset)).toBeLessThan(1)
      expect(r.width).toBeGreaterThan(0)
      expect(r.left + r.width).toBeLessThan(r.quote ?? 0)
      if (r.tag) {
        expect(r.tag.right).toBeLessThan(r.left)
        expect(Math.abs(r.tag.offset)).toBeLessThan(1)
      }
    }
  }
  await f.columns(2)
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    const rows = await Promise.all(words.map(measure))
    aligned(rows.map((r) => r.inset))
    aligned(rows.map((r) => r.width))
    if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, 'desktop', `conceal-pair-${width}.png`), animations: 'disabled', scale: 'css' })
  }
  await f.columns(1)
  const before = await measure('瓜実顔')
  await f.reveal('瓜実顔').click()
  await expect(f.reveal('瓜実顔')).toHaveCount(0)
  await expect(f.item('瓜実顔')).toContainText('瓜子脸')
  expect((await f.item('瓜実顔').locator('.context').boundingBox())?.x).toBe(before.quote)
  expect((await measure('判然')).left).toBe(before.left)
  await f.display.click()
  await f.showTags.click()
  await page.keyboard.press('Escape')
  await expect(tags('判然')).toHaveCount(0)
  const untagged = await Promise.all([own, '判然', '涙'].map(measure))
  aligned(untagged.map((r) => r.left))
  aligned(untagged.map((r) => r.width))
  expect(untagged[0]?.left).toBe(before.tag?.left)
  await f.conceal.click()
  await expect(f.reveal('判然')).toHaveCount(0)
})
