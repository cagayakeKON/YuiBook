import { file } from '../../files/rain.ts'
import { expect, test, text } from '../test.ts'

test('手机滚动正文保留原句的解析，书签和重开都落到滚动后首个完整句', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('yume')
  await reader.tapTo('quiet')
  await reader.word('c001-0003', 0).click()
  await expect(reader.folio).toHaveText('8%')
  await reader.tapCell(reader.cells.first())
  const picked = await reader.picked.getAttribute('data-id')
  const id = 'c001-0012'
  await reader.sentence(id).evaluate(async (e) => {
    e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))
    e.scrollIntoView({ block: 'start' })
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
  await reader.scroller.evaluate((e) => e.scrollBy(0, -72))
  await expect(reader.folio).toHaveText('32%')
  await expect(reader.sentence('c001-0003')).not.toBeInViewport()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0003')
  await expect(reader.picked).toHaveAttribute('data-id', picked ?? '')
  await page.keyboard.press('b')
  await reader.contents.open.click()
  await expect(reader.bookmarks.items).toHaveAttribute('data-id', id)
  await reader.contents.open.click()
  const top = await reader.topOf(id, 0)
  await reader.close.click()
  await expect(reader.analysis).toBeHidden()
  expect(await reader.topOf(id, 0)).toBeCloseTo(top, 0)
  await reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.read.click()
  await expect(reader.root).toHaveAttribute('data-id', 'yume')
  await expect(reader.sentence(id)).toBeInViewport()
  await expect(reader.folio).toHaveText('32%')
  await reader.toggleSound()
  await expect(reader.sentence(id)).toHaveAttribute('data-on', 'true')
})

test('两条书签重排到同页后，B 打开列表，移除其中一条可单独撤销', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('yume')
  for (const [q, id] of [
    ['瓜実顔', 'c001-0003'],
    ['色沢', 'c001-0012'],
  ] as const) {
    await reader.openFind()
    await reader.find.input.fill(q)
    await reader.find.item(id).click()
    await expect(reader.analysis).toHaveAttribute('data-id', id)
    await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
    await reader.bookmarks.toggle.click()
    await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
    await reader.close.click()
  }
  await page.setViewportSize({ width: 2560, height: 1600 })
  await expect(reader.root).toHaveAttribute('data-layout', 'two')
  await expect(reader.bookmarks.toggle).toHaveText('2')
  await page.keyboard.press('b')
  await expect(reader.bookmarks.items).toHaveCount(2)
  await expect(reader.bookmarks.item('c001-0012')).toHaveAttribute('aria-current', 'true')
  await reader.bookmarks.remove('c001-0003').click()
  await expect(reader.bookmarks.items).toHaveCount(1)
  await app.undo.click()
  await expect(reader.bookmarks.items).toHaveCount(2)
  await reader.bookmarks.item('c001-0003').click()
  await expect(reader.analysis).toBeHidden()
  expect(await app.heard()).toEqual([])
})

test('夹一个书签，从目录里找到它，跳回去；去掉了可以撤销，关掉再打开还在', async ({ app }) => {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  const reader = app.reader
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  const { bookmarks } = reader

  await reader.openBookmarks()
  await expect(bookmarks.empty).toBeVisible()
  await reader.contents.open.click()

  await reader.goTo('c003')
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
  await bookmarks.toggle.click()
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  await app.undo.click()
  await expect(bookmarks.items).toHaveCount(1)
  await expect(bookmarks.item('c003-0001')).toContainText(await reader.plain('c003-0001').then((s) => s ?? ''))
  await reader.contents.open.click()

  await reader.goTo('c004')
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
  await app.reopen()
  await reader.openBookmarks()
  await bookmarks.item('c003-0001').click()
  await expect(reader.contents.panel).toBeHidden()
  await expect(reader.text).toHaveAttribute('data-id', 'c003')
  await expect(reader.sentence('c003-0001')).toBeInViewport()
  await expect(reader.analysis).toBeHidden()
  expect(await app.heard()).toEqual([])
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')

  await reader.openBookmarks()
  await bookmarks.remove('c003-0001').click()
  await expect(bookmarks.empty).toBeVisible()
  await expect(app.toast).toContainText(text('reader', 'bookmark.removed'))
  await app.undo.click()
  await expect(bookmarks.items).toHaveCount(1)
})

test('只有一章的书也能夹；字号变了，书签还在原来那句话的地方', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  const { bookmarks } = reader
  await reader.turnTo('c001-0008')
  await reader.sentence('c001-0008').scrollIntoViewIfNeeded()
  await reader.openQuietly('c001-0008')
  await reader.close.click()
  await page.keyboard.press('b')
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  await reader.openBookmarks()
  const id = (await bookmarks.items.getAttribute('data-id')) ?? ''
  await reader.contents.open.click()

  await reader.openSettings()
  for (let n = 0; n < 3; n++) await reader.settings.larger.click()
  await reader.openSettings()
  await reader.openBookmarks()
  await bookmarks.item(id).click()
  await expect(reader.sentence(id)).toBeInViewport()
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('b')
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Control+z')
  await expect(bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
})

test('在扉页上夹，就是夹在开头', async ({ app }) => {
  const reader = await app.openBook('oz')
  await reader.bookmarks.toggle.click()
  await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  await reader.openBookmarks()
  await expect(reader.bookmarks.items).toHaveAttribute('data-id', 'c001-0001')
  await reader.bookmarks.remove('c001-0001').click()
  await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
})

test('翻过书签的那一页，按钮就空了；翻回来又是实心的', async ({ app }) => {
  const reader = await app.openBook('yume')
  const { root } = reader
  if ((await root.getAttribute('data-layout')) === 'scroll') await reader.turnBy('pages')
  await reader.turnTo('c001-0008')
  await reader.bookmarks.toggle.click()
  await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  // 提示还在的时候也点得到
  await expect(app.toast).toContainText(text('reader', 'bookmark.added'))
  await reader.nextPage.click()
  await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
  await reader.previousPage.click()
  await expect(reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
})
