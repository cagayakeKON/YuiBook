import { join } from 'node:path'
import { recording } from '../../files/recording.ts'
import { expect, test } from '../test.ts'

test('桌面书架用鼠标添加录音，取消或完成后保留原书和滚动位置', async ({ app, page }) => {
  const { shelf, recording: form } = app
  await app.start()
  const url = page.url()
  const book = shelf.book('rasho')
  await book.scrollIntoViewIfNeeded()
  const top = () => book.evaluate((node) => node.getBoundingClientRect().top)
  const y = await top()
  const open = async () => {
    await book.hover()
    await shelf.menu('rasho', 'Audio')
    await expect(form.dialog).toContainText('羅生門')
    await expect(app.reader.root).toHaveCount(0)
    await expect(page).toHaveURL(url)
  }
  await open()
  await expect(form.submit).toBeDisabled()
  if (process.env.YUIBOOK_REVIEW) await page.screenshot({ path: join(process.env.YUIBOOK_REVIEW, 'desktop-add-recording.png'), animations: 'disabled', scale: 'css' })
  await page.keyboard.press('Escape')
  await expect(form.dialog).toBeHidden()
  await expect.poll(top).toBeCloseTo(y, 0)
  await open()
  await form.sound.setInputFiles(recording('book.mp3'))
  await form.submit.click()
  await expect(form.dialog).toBeHidden()
  await open()
  await expect(form.dialog).toContainText('book.mp3')
  await expect(app.reader.sound.replace).toBeVisible()
  await form.cancel.click()
  await expect(form.dialog).toBeHidden()
  await expect(shelf.openBook).toHaveAttribute('data-id', 'yume')
  await expect.poll(top).toBeCloseTo(y, 0)
  expect(await app.heard()).toEqual([])
})
