import { file } from '../files/rain.ts'
import { expect, test } from './world.ts'

test('断网时导入日语 EPUB 和英语 TXT，在书里刷新、强行结束后重开都接着读', async ({ open, net }) => {
  const first = await open({ offline: true })
  const { app, page } = first
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  await expect(app.reader.sentence('c002-0001')).toBeVisible()
  await page.reload()
  await expect(app.reader.root).toHaveAttribute('data-id', id)
  await expect(app.reader.sentence('c002-0001')).toBeVisible()
  expect(new URL(page.url()).pathname).toContain(`/read/${id}`)
  await app.start()

  await app.openImport.click()
  const story = ['The Lighthouse', '', ...Array.from({ length: 30 }, (_, i) => `The keeper climbed the stairs and counted ${i + 1} ships before the lamp was lit.`)].join('\n')
  await app.importing.file.setInputFiles({ name: 'The Lighthouse.txt', mimeType: 'text/plain', buffer: Buffer.from(story) })
  await expect(app.importing.title).toHaveValue('The Lighthouse')
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const english = (await app.reader.root.getAttribute('data-id')) ?? ''
  await app.start()
  await expect(app.shelf.book(id)).toBeVisible()
  // 等书架写完再结束进程
  await page.waitForTimeout(600)
  await first.kill()

  const { app: again } = await open({ offline: true, data: first.data })
  await expect(again.shelf.book(id)).toBeVisible()
  await expect(again.shelf.book(english)).toBeVisible()
  await again.openBook(id)
  await expect(again.reader.sentence('c002-0001')).toBeVisible()
  expect(net.seen).toEqual([])
})
