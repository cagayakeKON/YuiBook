import { file } from '../../files/rain.ts'
import { expect, test, text } from '../test.ts'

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

  await reader.settings.open.click()
  for (let n = 0; n < 3; n++) await reader.settings.larger.click()
  await reader.settings.open.click()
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
