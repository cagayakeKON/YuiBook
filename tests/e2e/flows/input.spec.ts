import { expect, test } from '../test.ts'

/** 接了键盘的 iPad 也用得上，所以两种尺寸都测 */
test.describe('键盘', () => {
  test('空格播放和暂停，斜杠打开查询，Ctrl+F 在书里找，Esc 一层层关掉', async ({ app, page }) => {
    const reader = await app.openBook('yume')
    await page.keyboard.press('Space')
    await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
    await page.keyboard.press('Space')
    await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')

    await page.keyboard.press('/')
    await expect(app.lookup.sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(app.lookup.sheet).toBeHidden()

    await page.keyboard.press('Control+f')
    await expect(reader.find.input).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(reader.find.panel).toBeHidden()

    await reader.seeDetails('c001-0001', 0)
    await expect(reader.analysis).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(reader.analysis).toBeHidden()
  })
  test('Ctrl+Z 撤销刚才的操作；在输入框里时只撤销打的字', async ({ app, page }) => {
    await app.start()
    await app.shelf.menu('oz', 'Remove')
    await app.shelf.find('夢')
    await page.keyboard.press('Control+z')
    await app.shelf.find('')
    await expect(app.shelf.book('oz')).toHaveCount(0)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Control+z')
    await expect(app.shelf.book('oz')).toBeVisible()
  })
})

test.describe('拖进来、粘贴', () => {
  test('拖一个 TXT 到书架上，就开始导入', async ({ app, page }) => {
    await app.start()
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File(['It was raining.'], 'Rain.txt', { type: 'text/plain' }))
      document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    })
    await expect(app.importing.title).toHaveValue('Rain')
    await expect(app.importing.opening).toContainText('It was raining.')
    await app.importing.cancel.click()
    await expect(app.importing.dialog).toBeHidden()
  })
  test('读书时拖一张图片进来，在旁边查它', async ({ app, page }) => {
    await app.openBook('yume')
    await page.evaluate(async () => {
      const blob = await new Promise<Blob | null>((done) => Object.assign(document.createElement('canvas'), { width: 60, height: 40 }).toBlob(done))
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([blob as Blob], 'x.png', { type: 'image/png' }))
      document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    })
    await expect(app.lookup.sheet).toBeVisible()
    await expect(app.lookup.preview).toBeVisible()
    await expect(app.lookup.error).toBeHidden()
    await app.lookup.confirmImage.click()
    await expect(app.lookup.error).toBeVisible()
  })
})
