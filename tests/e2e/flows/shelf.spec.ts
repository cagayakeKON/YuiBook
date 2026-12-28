import type { Locator } from '@playwright/test'
import { expect, test, text } from '../test.ts'

test.describe('手机书架', () => {
  test.beforeEach(async ({ page, app }, info) => {
    test.skip(info.project.name !== 'phone', '手机触摸操作')
    await app.start()
    await expect(app.shelf.expand).toBeInViewport()
    await expect(page).toHaveURL(/\/$/)
  })
  test('滑动首尾循环，切换译文和展开原句都不启动播放或 AI', async ({ app, page, services }) => {
    const s = app.shelf
    await s.swipe('right')
    await expect(s.openBook).toHaveAttribute('data-id', 'alice')
    await s.swipe('left')
    await expect(s.openBook).toHaveAttribute('data-id', 'yume')
    await expect(s.read).toHaveText(text('shelf', 'start'))
    const original = await s.passage.innerText()
    const translation = await s.translation.innerText()
    await s.translate.click()
    await expect(s.translation).toHaveText(text('shelf', 'showTranslation'))
    await s.passage.click()
    await expect(s.excerpt).toContainText(original)
    await expect(s.excerpt).not.toContainText(translation)
    await page.goBack()
    await expect(s.excerpt).toBeHidden()
    await s.translate.click()
    await s.translation.click()
    await expect(s.excerpt).toContainText(translation)
    expect(await app.heard()).toEqual([])
    expect(services.count).toEqual({ asked: 0, said: 0, heard: 0 })
    await s.excerptRead.click()
    await expect(app.reader.root).toHaveAttribute('data-id', 'yume')
  })
  test('原句预览不显示关闭按钮，短拉回弹，下拉或点遮罩关闭', async ({ app, page }) => {
    const s = app.shelf
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await s.passage.tap()
    await s.excerptHandle.tap({ trial: true })
    await expect(s.excerptClose).toHaveCount(0)
    const top = () => s.excerpt.evaluate((el) => Math.round(el.getBoundingClientRect().top))
    const rest = await top()
    await s.drag(s.excerptHandle, 0, 24, async () => {
      await expect.poll(top).toBe(rest + 24)
    })
    await expect.poll(top).toBe(rest)
    await s.drag(s.excerptHandle, 0, 110)
    await expect(s.excerpt).toBeHidden()
    await s.translation.tap()
    await expect.poll(top).toBe(rest)
    await s.drag(s.excerptText, 0, 100)
    await expect(s.excerpt).toBeHidden()
    await expect(s.openBook).toHaveAttribute('data-id', 'yume')
    await expect(page).toHaveURL(/\/$/)
    await s.passage.tap()
    await expect.poll(top).toBe(rest)
    await page.touchscreen.tap(40, rest / 2)
    await expect(s.excerpt).toBeHidden()
  })
  test('原句预览长句先滚动，回到顶部再下拉才关闭', async ({ app }) => {
    const { shelf: s, reader, importing } = app
    await app.openImport.click()
    await importing.paste.click()
    await importing.title.fill('长句预览')
    await importing.text.fill(`${'山の向こうに海が見えて、'.repeat(22)}日が沈んだ。`)
    await importing.submit.click()
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20000 })
    await reader.back.click()
    await s.passage.tap()
    await expect(s.excerptText).toContainText('日が沈んだ')
    const scroll = () => s.excerptText.evaluate((el) => el.scrollTop)
    await s.drag(s.excerptText, 0, -160)
    await expect.poll(scroll).toBeGreaterThan(0)
    await s.excerptText.evaluate((el) => {
      el.scrollTop = 50
    })
    await s.drag(s.excerptText, 0, 120)
    await expect.poll(scroll).toBe(0)
    await expect(s.excerpt).toBeVisible()
    await s.drag(s.excerptText, 0, 120)
    await expect(s.excerpt).toBeHidden()
  })
  test('上拉书库、按语言和进度筛选、切换列表、预览另一本书', async ({ app, page }) => {
    const s = app.shelf
    await s.more.click()
    await s.menuItem('Finish').click()
    await s.swipe('up')
    await expect(s.cover('yume')).toBeInViewport()
    await s.select('status', 'finished')
    await expect(s.books).toHaveCount(1)
    await expect(s.book('yume')).toContainText('100%')
    await s.select('status', 'unread')
    await s.select('filter', 'en')
    await expect(s.books).toHaveCount(2)
    await s.select('sort', 'title')
    await expect(s.books.first()).toHaveAttribute('data-id', 'alice')
    await s.view.click()
    await expect(s.bookTitle('oz')).toBeInViewport()
    await s.openMenu('oz')
    await s.preview.click()
    await expect(s.openBook).toHaveAttribute('data-id', 'oz')
    await expect(s.art).toBeInViewport()
    await s.expand.click()
    await expect(s.bookTitle('oz')).toBeInViewport()
    await page.goBack()
    await expect(s.art).toBeInViewport()
  })
  test('从全部小说取消搜索时每帧都停在书库，保留语言、进度和位置', async ({ app, page }) => {
    const s = app.shelf
    await s.expand.click()
    await expect(s.cover('yume')).toBeInViewport()
    await s.select('filter', 'en')
    await s.select('status', 'unread')
    // 等筛选面板收完，直接在吸顶搜索按钮的屏幕位置轻点，避免自动滚动到按钮的文档坐标。
    await expect
      .poll(() =>
        s.phoneSearch.evaluate((el) => {
          const b = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        }),
      )
      .toBe(true)
    await expect(s.books).toHaveCount(2)
    const top = await s.root.evaluate((el) => el.scrollTop)
    for (const back of [false, true]) {
      const pos = await s.phoneSearch.boundingBox()
      if (!pos) throw new Error('手机搜索入口不可见')
      await page.touchscreen.tap(pos.x + pos.width / 2, pos.y + pos.height / 2)
      await expect(s.search).toBeFocused()
      await expect(s.books).toHaveCount(6)
      await s.search.fill('羅生門')
      // 只看动画结束时的 scrollTop 会漏掉闪回封面的一帧。
      const frames = s.root.evaluate(
        (el) =>
          new Promise<number[]>((resolve) => {
            const offsets: number[] = []
            const next = () => {
              if (!el.querySelector('header[data-search]')) offsets.push(el.scrollTop)
              if (offsets.length === 10) resolve(offsets)
              else requestAnimationFrame(next)
            }
            next()
          }),
      )
      if (back) await page.goBack()
      else await s.toggleSearch.click()
      await expect(s.search).toHaveCount(0)
      expect(await frames).toEqual(Array(10).fill(top))
      await expect(s.books).toHaveCount(2)
      await expect(s.cover('oz')).toBeInViewport()
    }
    await page.goBack()
    await expect(s.art).toBeInViewport()
  })
  test('收起书库后可重新展开，切换收藏原句并返回原书', async ({ app }) => {
    const s = app.shelf
    await s.expand.click()
    await s.phoneSearch.click()
    await expect(s.search).toBeFocused()
    await s.toggleSearch.click()
    await expect(s.cover('yume')).toBeInViewport()
    await s.collapse.click()
    await expect(s.art).toBeInViewport()
    await s.expand.click()
    const id = await s.quote.getAttribute('data-id')
    await s.next.click()
    await expect(s.quote).not.toHaveAttribute('data-id', id ?? '')
    await s.quoteText.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  })
})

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
    await app.shelf.paste.click()
    await app.importing.text.fill('雨が降った。')
    await app.importing.cancel.click()
    await app.shelf.paste.click()
    await expect(app.importing.text).toHaveValue('雨が降った。')
    await app.importing.cancel.click()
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
    await app.shelf.edit.volume.fill('6.5')
    await app.shelf.edit.save.click()
    await expect(app.shelf.book('rasho')).toContainText('らしょうもん')

    await app.shelf.menu('rasho', 'Edit')
    await expect(app.shelf.edit.volume).toHaveValue('6.5')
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

test('示例可收起和恢复，找书时聚焦，结束时回原位置', async ({ app }) => {
  await app.start()
  const s = app.shelf
  if (await s.phoneSearch.isVisible()) {
    await s.phoneSearch.click()
    await expect(s.search).toBeFocused()
    await s.search.fill('找不到的书')
    await expect(s.lookUp).toBeVisible()
    await s.toggleSearch.click()
    await expect(s.search).toHaveCount(0)
    await expect(s.phoneSearch).toBeInViewport()
  }
  await s.samples.click()
  await expect(s.books).toHaveCount(0)
  await app.reopen()
  await expect(s.openBook).toHaveCount(0)
  await s.samples.click()
  await expect(s.books).toHaveCount(6)
})

test('书架空间紧时阅读和播放同排，触控区域彼此独立', async ({ app, page }, info) => {
  await app.start()
  const { shelf } = app
  const sizes =
    info.project.name === 'ipad'
      ? ([
          [1024, 768],
          [1080, 800],
          [1180, 820],
          [820, 1180],
        ] as const)
      : ([
          [360, 800],
          [390, 844],
        ] as const)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await expect(shelf.read).toBeInViewport()
    await expect(shelf.playPreview).toBeInViewport()
    await expect
      .poll(async () => {
        const a = await shelf.read.boundingBox(),
          b = await shelf.playPreview.boundingBox()
        return !!a && !!b && Math.abs(a.y - b.y) < 1 && a.height === b.height && a.width >= 44 && b.width >= 44 && a.x + a.width + 8 <= b.x
      })
      .toBe(true)
  }
})

test('215 句查找到末句，换词后重新分批', async ({ app }) => {
  // 导入临时书后分别进入两次阅读器，书架上还要换词重查。
  test.slow()
  await app.start()
  await app.openImport.click()
  await app.importing.paste.click()
  await app.importing.title.fill('同词检索')
  await app.importing.text.fill('雨が降っている。\n'.repeat(215))
  await app.importing.submit.click()
  const { reader, shelf } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await reader.openFind()
  await reader.find.input.fill('雨')
  await expect(reader.find.items).toHaveCount(100)
  await reader.find.more.click()
  await expect(reader.find.items).toHaveCount(200)
  await reader.find.more.click()
  await expect(reader.find.items).toHaveCount(215)
  await expect(reader.find.items.last()).toHaveAttribute('data-id', 'c001-0215')
  await reader.find.items.last().click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0215')
  await app.start()
  await shelf.find('雨')
  await expect(shelf.foundItems).toHaveCount(8)
  await shelf.moreResults.click()
  await expect(shelf.foundItems).toHaveCount(200)
  await shelf.moreResults.click()
  await expect(shelf.foundItems).toHaveCount(217)
  expect(new Set(await shelf.foundItems.evaluateAll((list) => list.map((x) => x.getAttribute('data-id')))).size).toBe(217)
  await expect(shelf.moreResults).toHaveCount(0)
  await shelf.find('雨が降っている')
  await expect(shelf.foundItems).toHaveCount(8)
  await shelf.moreResults.click()
  await shelf.moreResults.click()
  await expect(shelf.foundItems).toHaveCount(215)
  await shelf.foundItems.last().click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0215')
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
