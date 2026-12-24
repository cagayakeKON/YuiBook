import type { Locator } from '@playwright/test'
import { expect, test, text } from '../test.ts'

test('换一本书，整个界面跟着换颜色；关掉再打开还是这一本', async ({ app }) => {
  await app.start()
  await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
  const before = await app.color()

  await app.shelf.spine('rasho').click()

  await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
  await expect.poll(app.color).not.toBe(before)
  const after = await app.color()
  await app.reopen()
  await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
  expect(await app.color()).toBe(after)
})

test('iPad 上侧边栏的第一个图标，和摊开的书上边对齐', async ({ app, page }) => {
  // 手机的导航在底边
  if ((page.viewportSize()?.width ?? 0) < 600) return
  await app.start()
  const top = (l: Locator) => l.evaluate((e) => Math.round(e.getBoundingClientRect().top))
  expect(await top(app.nav.shelf)).toBe(await top(app.shelf.openBook))
})

test.describe('增删改', () => {
  test('移除一本书，撤销就回来', async ({ app }) => {
    await app.start()
    await app.shelf.menu('oz', 'Remove')
    await expect(app.shelf.book('oz')).toHaveCount(0)
    await app.undo.click()
    await expect(app.shelf.book('oz')).toBeVisible()
  })
  test('全部移除以后是空的书架，可以把示例书放回来', async ({ app }) => {
    await app.start()
    for (const id of ['yume', 'rasho', 'ginga', 'neko', 'oz', 'alice']) {
      await app.shelf.menu(id, 'Remove')
      await expect(app.shelf.book(id)).toHaveCount(0)
    }
    await expect(app.shelf.empty).toBeVisible()
    await app.shelf.restore.click()
    await expect(app.shelf.openBook).toBeVisible()
    await expect(app.shelf.book('alice')).toBeVisible()
  })
  test('改书名，再恢复原样；书名清空就还用原来的', async ({ app }) => {
    await app.start()
    await app.shelf.menu('rasho', 'Edit')
    await app.shelf.edit.title.fill(' ')
    await app.shelf.edit.save.click()
    await expect(app.shelf.book('rasho')).toContainText('羅生門')
    await app.shelf.menu('rasho', 'Edit')
    await app.shelf.edit.title.fill('らしょうもん')
    await app.shelf.edit.save.click()
    await expect(app.shelf.book('rasho')).toContainText('らしょうもん')

    await app.shelf.menu('rasho', 'Edit')
    await app.shelf.edit.reset.click()
    await expect(app.shelf.book('rasho')).toContainText('羅生門')
  })
  test('换成自己的封面，颜色跟着变；图片打不开时说明', async ({ app, page }) => {
    await app.start()
    const before = await app.color()
    await app.shelf.menu('yume', 'Cover')
    await app.shelf.covers.file.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('不是图片') })
    await expect(app.toast).toContainText(text('common', 'message.badImage'))

    // 一张全绿的图
    const green = await page.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 40, height: 60 })
      const g = c.getContext('2d')
      if (g) g.fillStyle = '#0a7a3c'
      g?.fillRect(0, 0, 40, 60)
      return c.toDataURL('image/png').split(',')[1] ?? ''
    })
    await app.shelf.covers.file.setInputFiles({ name: 'green.png', mimeType: 'image/png', buffer: Buffer.from(green, 'base64') })
    await expect(app.shelf.covers.dialog).toBeHidden()
    await expect.poll(app.color).not.toBe(before)
    await app.undo.click()
    await expect.poll(app.color).toBe(before)
  })
  test('标为读完，再从头读', async ({ app }) => {
    await app.start()
    await app.shelf.menu('yume', 'Finish')
    await expect(app.shelf.openBook).toContainText(text('shelf', 'readAll'))
    await app.shelf.menu('yume', 'Restart')
    await expect(app.shelf.read).toHaveText(text('shelf', 'start'))
    await app.undo.click()
    await expect(app.shelf.read).toHaveText(text('shelf', 'resume'))
  })
})

test.describe('找', () => {
  test('找正文里的一句，点了直接打开那一句', async ({ app }) => {
    await app.start()
    await app.shelf.find('瓜実顔')
    await app.shelf.foundItems.first().click()
    await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0003')
  })
  test('书架上没有的，可以拿去查', async ({ app }) => {
    await app.start()
    await app.shelf.find('蜻蛉')
    await app.shelf.lookUp.click()
    await expect(app.lookup.root).toBeVisible()
    await expect(app.lookup.error).toBeVisible()
  })
})

test('打不开本机数据时，说明原因，不是一片空白', async ({ app, page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('blocked', 'InvalidStateError')
    }
  })
  await page.goto('/')
  await expect(app.problem).toContainText(text('common', 'error.start'))
})
