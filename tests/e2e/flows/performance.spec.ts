import { ids } from '@yuibook/web/src/testids.ts'
import { edgeReaderBook, file, pairedBooks, splitBoundaryBook } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'

/** 阅读器性能与正确性不变量回归：1,500 句长章有界挂载、1,501 句拆章边界、极端排版、快进快退与跨书进度隔离 */
test.beforeEach(() => test.slow())

async function importEpub(app: App, bytes: Uint8Array, name: string): Promise<string> {
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(bytes, name))
  await expect(app.importing.chapters).toBeVisible({ timeout: 20_000 })
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 25_000 })
  return (await app.reader.root.getAttribute('data-id')) ?? ''
}

test('1,500 句长章：有界挂载保持低 DOM 量、补齐前后字位不漂移、支持原生选字，同长改字后缓存失效且回到原句', async ({ app, page }) => {
  await app.reader.watchOpening()
  await app.start()
  const { longChapters } = pairedBooks()
  const bookId = await importEpub(app, longChapters, 'paired-long.epub')
  const paged = (await app.reader.root.getAttribute('data-layout')) !== 'scroll'

  // 通过书内搜索直达第一章中段第 751 句
  await app.reader.showHeader()
  await app.reader.openFind()
  await app.reader.find.input.fill('記録750')
  const hit = app.reader.find.items.first()
  await expect(hit).toBeVisible({ timeout: 15_000 })
  const targetId = (await hit.getAttribute('data-id')) ?? 'c001-0751'
  await hit.click()
  await expect(app.reader.sentence(targetId)).toBeInViewport({ timeout: 15_000 })
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })

  // 停在长章中段：已挂载块数应远小于整章 76 块
  const mountedBefore = await page.locator('article > [data-run]').count()
  expect(mountedBefore).toBeGreaterThan(0)
  expect(mountedBefore).toBeLessThanOrEqual(14)

  // 返回书架后立刻重开（600ms 内，验证防误触不吞正常返回后重开）
  const at = await app.reader.firstInView()
  await app.reader.showHeader()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.cover(bookId).click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(app.reader.sentence(at)).toBeInViewport()

  // 重开后 DOM 挂载仍保持有界
  const mountedAfter = await page.locator('article > [data-run]').count()
  expect(mountedAfter).toBeLessThanOrEqual(14)

  // 原生拖选多词仍可用
  await app.reader.select(at, 0, 2)
  await expect(app.reader.selection.note).toBeVisible()
  await page.evaluate(() => getSelection()?.removeAllRanges())

  // 翻页模式下验证：持久缓存冷启动命中，以及等长改字后 contentHash 变化触发缓存失效并仍准确回到原句
  if (paged) {
    const beforeCache = await page.evaluate(() => localStorage.getItem('yuibook.lastPages') ?? '')
    expect(beforeCache).toContain('r2/')
    await app.reopen()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
    await expect(app.reader.sentence(at)).toBeInViewport()
    expect(await page.locator('article > [data-run]').count()).toBeLessThanOrEqual(14)

    // 等长改字（同字符数、不同字形）应使 r2 排版指纹失效，重开后仍精准定位到该句
    const original = (await app.reader.plain(at)) ?? ''
    if (original.length >= 2) {
      const replacement = `${original[0] === 'あ' ? 'い' : 'あ'}${original.slice(1)}`
      await app.reader.seeDetails(at)
      await expect(app.reader.analysis).toBeVisible()
      await app.reader.menu('Edit')
      await expect(app.reader.edit.dialog).toBeVisible()
      await app.reader.edit.text.fill(replacement)
      await app.reader.edit.save.click()
      await expect(app.reader.edit.dialog).toBeHidden()
      await app.reader.close.click()
      await expect(app.reader.analysis).toBeHidden()
      await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
      await expect.poll(() => page.evaluate(() => localStorage.getItem('yuibook.lastPages') ?? '')).not.toBe(beforeCache)
      await app.reopen()
      await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
      await expect(app.reader.sentence(at)).toBeInViewport()
    }
  }
})

test('1,501 句拆章边界：自动拆分为两章，跨拆章边界切换、书签与进度正确保留', async ({ app, page }) => {
  await app.start()
  const bookId = await importEpub(app, splitBoundaryBook(), 'split-1501.epub')
  await app.reader.showHeader()
  await app.reader.contents.open.click()
  await expect(page.getByTestId(ids.reader.contentsItem)).toHaveCount(2)
  await app.reader.contents.item('c002').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(app.reader.text).toHaveAttribute('data-id', 'c002')
  await app.reader.showHeader()
  await app.reader.bookmarks.toggle.click()
  await expect(app.reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  // 返回书架再重开，仍留在第二章且挂载有界
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.cover(bookId).click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(app.reader.text).toHaveAttribute('data-id', 'c002')
  expect(await page.locator('article > [data-run]').count()).toBeLessThanOrEqual(14)
})

test('极端排版边界：密集注音单段、跨栏长句与纯图章渲染稳定，切换章节不报错', async ({ app, page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await app.start()
  await importEpub(app, edgeReaderBook(), 'edge-reader.epub')
  await expect(app.reader.sentence('c001-0002')).toBeVisible()
  await app.reader.showHeader()
  await app.reader.contents.open.click()
  await expect(page.getByTestId(ids.reader.contentsItem)).toHaveCount(3)
  await app.reader.contents.item('c002').click()
  await expect(app.reader.text).toHaveAttribute('data-id', 'c002')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.goTo('c003')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  expect(errors).toEqual([])
})

test('快进快退与 A→B 切书：快速切书并立刻退出不会把 B 的句号写回 A 的进度', async ({ app, page }) => {
  await app.start()
  // 先读样书 A（yume）并翻到靠后位置
  await app.shelf.cover('yume').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const paged = (await app.reader.root.getAttribute('data-layout')) !== 'scroll'
  if (paged) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(200)
  } else {
    await app.reader.scroller.evaluate((el) => el.scrollBy(0, 600))
    await page.waitForTimeout(200)
  }
  const aSentence = await app.reader.firstInView()
  // 立刻退出（不等 300ms 定时），已看到的进度应保留
  await app.reader.showHeader()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()

  // 快速切到书 B（oz）并立刻退出，不应污染 A 的进度
  await app.shelf.cover('oz').click()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()

  // 回到书 A，仍停在原先读到的位置
  await app.shelf.cover('yume').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(app.reader.sentence(aSentence)).toBeInViewport()
})

test('开启动画下拖拽解析分界，释放后仍停在目标句不丢失位置', async ({ app, page }) => {
  await app.start()
  await app.shelf.cover('yume').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const side = await app.reader.root.evaluate(() => innerWidth >= 900)
  test.skip(!side, '仅横屏侧栏模式有垂直分界线')
  const firstId = await app.reader.firstInView()
  await app.reader.seeDetails(firstId)
  await app.reader.startsAtTop(firstId)
  const box = await app.reader.grip.boundingBox()
  expect(box).not.toBeNull()
  if (box) {
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx - 80, cy, { steps: 6 })
    await page.mouse.up()
  }
  await expect(app.reader.analysis).toBeVisible()
  await expect(app.reader.sentence(firstId)).toBeInViewport()
})
