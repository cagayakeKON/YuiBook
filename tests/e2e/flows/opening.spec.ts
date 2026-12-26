import { ids } from '@yuibook/web/src/testids.ts'
import { file, longBook } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'

/** 一章很长的书，打开时要顺：先只画眼前的几页，动画放完再一份一份补上整章 */
// 要导入、翻页、关掉再打开，才轮到看动画
test.beforeEach(() => test.slow())
test.use({ contextOptions: { reducedMotion: 'no-preference' } })

test('点封面打开扉页时，封面放大到扉页，不能只有旧封面淡出', async ({ app }) => {
  await app.reader.watchOpening()
  await app.start()
  await app.shelf.cover('rasho').click()
  const { first } = await app.reader.opened()
  expect(first.coverGrows).toBe(true)
  expect(first.coverLeaves).toBe(false)
})

/** 导入一本只有一章、很长的书，停在中间，回到书架 */
async function leaveInMiddle(app: App) {
  await app.reader.watchOpening()
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(longBook(), 'long.epub'))
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  const paged = (await app.reader.root.getAttribute('data-layout')) !== 'scroll'
  if (paged) await app.reader.turnTo('c001-0180')
  else await app.reader.sentence('c001-0180').scrollIntoViewIfNeeded()
  // 记下的是这一页上开头的第一句
  const at = await app.reader.firstSentence()
  // 位置停一会儿才存
  await app.reopen()
  await app.reader.showHeader()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  return { id, paged, at }
}

test('停在一章的中间打开书：动画里只画眼前的几段，补上整章以后，眼前的字一个也没动', async ({ app }) => {
  const { id } = await leaveInMiddle(app)
  await app.shelf.cover(id).click()
  const { first, now } = await app.reader.opened()
  expect(first.state).toBe('opening')
  expect(first.drawn).toBeGreaterThan(20)
  expect(first.drawn).toBeLessThan(now.drawn / 2)
  expect(Object.keys(first.words).length).toBeGreaterThan(20)
  expect(Object.keys(now.words)).toEqual(Object.keys(first.words))
  for (const [word, [x, y]] of Object.entries(first.words)) {
    const [left = 0, top = 0] = now.words[word] ?? []
    expect(Math.abs(left - x), word).toBeLessThan(1)
    expect(Math.abs(top - y), word).toBeLessThan(1)
  }
  // 这里看不到扉页，封面自己淡掉，不能一直盖在字上
  expect(first.coverLeaves).toBe(true)
  expect(first.coverGrows).toBe(false)
  await app.reader.showHeader()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await expect(app.reader.root).toHaveCount(0)
})
test('动画还没放完就翻页，补上整章以后翻过去，不会丢', async ({ app, page }) => {
  const { id, paged } = await leaveInMiddle(app)
  test.skip(!paged, '往下滚时没有页')
  await app.shelf.cover(id).click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'opening')
  const before = Number.parseInt((await app.reader.folio.textContent()) ?? '', 10)
  await page.keyboard.press('ArrowRight')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(app.reader.folio).toContainText(`${before + 1} /`)
})
test('阅读画面刚换上来的那一刻就按了翻页键，也算数', async ({ app, page }) => {
  const { id, paged } = await leaveInMiddle(app)
  test.skip(!paged, '往下滚时没有页')
  // 换画面要忙一会儿，这中间按的键排着队，画面一换好就到，比 React 收尾还早
  await page.evaluate(
    ({ root, folio }) => {
      const watch = new MutationObserver(() => {
        const reader = document.querySelector(`[data-testid="${root}"]:not([data-closed] *)`)
        if (reader?.getAttribute('data-state') !== 'opening') return
        watch.disconnect()
        Object.assign(window, { was: reader.querySelector(`[data-testid="${folio}"]`)?.textContent })
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      })
      watch.observe(document.body, { childList: true, subtree: true })
    },
    { root: ids.reader.page, folio: ids.reader.folio },
  )
  await app.shelf.cover(id).click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const before = Number.parseInt(await page.evaluate(() => (window as unknown as { was: string }).was), 10)
  await expect(app.reader.folio).toContainText(`${before + 1} /`)
})
test('窗口大小变了，上次那一页对不上：先空着，排到了再从原来的那一句显示', async ({ app, page }) => {
  const { id, paged, at } = await leaveInMiddle(app)
  test.skip(!paged, '往下滚时不用知道上次那一页')
  await page.setViewportSize({ width: 1080, height: 760 })
  await app.shelf.cover(id).click()
  const { first, now } = await app.reader.opened()
  // 从章首排过来的几段在画面外面，不能让人看见别的页
  expect(first).toMatchObject({ state: 'opening', words: {} })
  expect(first.drawn).toBeLessThan(now.drawn / 2)
  expect(Object.keys(now.words).length).toBeGreaterThan(20)
  await expect(app.reader.sentence(at)).toBeInViewport()
})
