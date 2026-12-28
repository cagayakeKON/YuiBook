import type { Locator, Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

test.beforeEach(({ app }) => app.start('/favorites'))

// iPad 也算触屏，按宽度分
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600
const top = async (app: App, name: string) => (await app.favorites.item(name).boundingBox())?.y ?? Number.NaN
/** 滚到离上边 180 的地方，不管它原来在哪里 */
const upTo = (app: App, name: string) => app.favorites.item(name).evaluate((row) => row.closest('[data-scroller]')?.scrollBy(0, row.getBoundingClientRect().top - 180))
const nameAt = async (app: App, n: number) => (await app.favorites.items.nth(n).getAttribute('data-id')) ?? ''
/** 字伸到外面去的 */
const sticksOut = (box: Locator) =>
  box.evaluate((el) => {
    const edge = el.getBoundingClientRect()
    return [...el.querySelectorAll('span,b,h1,p,q')].filter((x) => x.textContent && x.getBoundingClientRect().right > edge.right + 1).map((x) => x.textContent)
  })
/** 点得到的地方，按钮看得见的那一块外面还有一圈 */
const reach = (button: Locator) =>
  button.evaluate((el) => {
    const [box, more] = [el.getBoundingClientRect(), getComputedStyle(el, '::after')]
    return Math.round(Math.min(Math.max(box.width, Number.parseFloat(more.width) || 0), Math.max(box.height, Number.parseFloat(more.height) || 0)))
  })
const kindsOf = (app: App) => app.favorites.items.evaluateAll((list) => list.map((e) => (e as HTMLElement).dataset.kind))

test.describe('手机复习与单词详情', () => {
  test.beforeEach(({ page }) => test.skip(!phone(page), '手机布局'))

  test('手机收藏搜索内置返回，设置无样张，筛选面板随内容收拢', async ({ app, page }) => {
    const f = app.favorites
    await f.find('判然')
    await expect(f.search).toBeFocused()
    expect(await f.search.evaluate((input) => input.parentElement?.firstElementChild?.getAttribute('data-testid'))).toBe(ids.favorites.searchClose)
    await f.searchClose.click()
    await expect(f.searchOpen).toBeVisible()
    await f.display.click()
    await expect(f.displayPage.getByTestId(ids.favorites.item)).toHaveCount(0)
    await expect(f.showQuote).toBeInViewport()
    await f.doneDisplay.click()
    await page.setViewportSize({ width: 390, height: 950 })
    await f.filter.button.click()
    await expect(f.filter.done).toBeInViewport()
    const gap = await f.filter.done.evaluate((el) => innerHeight - el.getBoundingClientRect().bottom)
    expect(gap).toBeLessThan(38)
    expect(gap).toBeGreaterThanOrEqual(0)
    const rights = await f.filter.panel.locator('small').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().right))
    expect(rights.length).toBeGreaterThan(1)
    expect(Math.max(...rights) - Math.min(...rights)).toBeLessThan(1)
    await f.filter.option('夢十夜').click()
    await page.goBack()
    await expect(f.filter.panel).toBeHidden()
    await expect(f.filter.chips).toHaveCount(0)
  })
  test('句子和语法沿用手机详情，保留拆解、例句、来源和翻页', async ({ app, page }) => {
    const f = app.favorites,
      d = f.detail
    for (const kind of ['sentence', 'grammar'] as const) {
      await f.kind(kind).click()
      await expect(f.items.first()).toHaveAttribute('data-kind', kind)
      const name = await nameAt(app, 0)
      await f.open(name)
      await expect(d.root).toHaveCSS('background-image', /gradient/)
      await expect(d.source.locator('svg[viewBox="0 0 400 72"],img')).toHaveCount(0)
      await expect(d.toBook).toContainText('夢十夜')
      await expect(d.play).toBeVisible()
      const tab = (name: string) => page.getByTestId(ids.lookup.studyTab).and(page.locator('[data-id="' + name + '"]'))
      if (kind === 'sentence') await tab('notes').click()
      await expect(d.write).toBeVisible()
      if (kind === 'sentence') await tab('sentence').click()
      await expect(d.extra).toBeVisible()
      if (kind === 'grammar') await expect(d.source.locator('mark').first()).toBeVisible()
      await expect(page.getByTestId(ids.favorites.detailForm)).toHaveCount(0)
      await page.getByTestId(ids.favorites.detailTranslation).click()
      await expect(page.getByTestId(ids.favorites.detailTranslation)).toHaveAttribute('aria-expanded', 'false')
      await d.next.click()
      await expect(d.root).not.toHaveAttribute('data-id', name)
      await d.previous.click()
      await expect(d.root).toHaveAttribute('data-id', name)
      await f.leave()
    }
  })
  test('逐词揭晓不改长期显示设置，详情和工具栏随主题变化', async ({ app, page }) => {
    const f = app.favorites
    const bg = (el: Locator) => el.evaluate((node) => getComputedStyle(node).backgroundImage)
    const light = await bg(f.root)
    expect(light).toContain('gradient')
    const before = await top(app, '判然')
    await f.conceal.click()
    await f.reveal('瓜実顔').click()
    await expect(f.reveal('瓜実顔')).toHaveCount(0)
    await expect(f.reveal('判然')).toBeVisible()
    expect(Math.abs((await top(app, '判然')) - before)).toBeLessThan(1)
    await f.display.click()
    await expect(f.showMeaning).toBeChecked()
    await f.doneDisplay.click()
    await f.conceal.click()
    await expect(f.reveal('判然')).toHaveCount(0)
    await f.open('瓜実顔')
    const d = f.detail
    const paper = await bg(d.root)
    expect(paper).toContain('gradient')
    await expect(d.root.locator('img,svg[viewBox="0 0 400 72"]')).toHaveCount(0)
    await expect(d.toBook).toContainText('夢十夜')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => bg(d.root)).not.toBe(paper)
    await f.leave()
    await expect.poll(() => bg(f.root)).not.toBe(light)
    const dark = await bg(f.root)
    await app.nav.shelf.click()
    await app.shelf.spine('rasho').click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
    await app.nav.favorites.click()
    await expect.poll(() => bg(f.root)).not.toBe(dark)
    await app.settings.go('look')
    await app.settings.colors.click()
    await app.settings.themeColorCustom.fill('#2a6f8a')
    await app.settings.dismiss()
    await app.nav.favorites.click()
    const custom = await bg(f.root)
    await f.open('瓜実顔')
    const customWord = await bg(d.root)
    await f.leave()
    await app.nav.shelf.click()
    await app.shelf.spine('yume').click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
    await app.nav.favorites.click()
    await expect.poll(() => bg(f.root)).toBe(custom)
    await f.open('瓜実顔')
    await expect.poll(() => bg(d.root)).toBe(customWord)
  })

  test('详情左右滑按列表顺序翻词，边缘返回区和中断的拖动不翻词', async ({ app, page, services }) => {
    const f = app.favorites
    await f.open('瓜実顔')
    const d = f.detail
    const swipe = async (start: number, end: number, cancel = false) => {
      const cdp = await page.context().newCDPSession(page)
      try {
        const y = 350
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start, y }] })
        for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start + ((end - start) * i) / 8, y }] })
        await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] })
      } finally {
        await cdp.detach()
      }
    }
    await swipe(385, 65)
    await expect(d.text).toHaveText('瓜実顔')
    await swipe(300, 60, true)
    await expect(d.text).toHaveText('瓜実顔')
    await swipe(300, 60)
    await expect(d.text).toHaveText('判然')
    await swipe(60, 300)
    await expect(d.text).toHaveText('瓜実顔')
    expect(services.count).toEqual({ asked: 0, said: 0, heard: 0 })
    await page.goBack()
    await expect(d.root).toBeHidden()
    await expect(f.item('瓜実顔')).toBeInViewport()
  })
})

/** 每一条里的勾，都没有压在字上 */
const clearOfText = (app: App) =>
  app.favorites.items.evaluateAll((list) =>
    list.flatMap((row) => {
      const check = row.querySelector('.check')?.getBoundingClientRect()
      if (!check) return [`${(row as HTMLElement).dataset.id} 没有勾`]
      const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      const hit: string[] = []
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        // 空着的“详情”占着位置，看不见
        if (!node.parentElement?.checkVisibility({ visibilityProperty: true })) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const b of range.getClientRects()) if (b.width > 1 && b.left < check.right - 1 && b.right > check.left + 1 && b.top < check.bottom - 1 && b.bottom > check.top + 1) hit.push(node.textContent ?? '')
      }
      return hit
    }),
  )

test.describe('自己加', () => {
  test('什么都没填时说明，填好就排在最前面，关掉再打开还在', async ({ app }) => {
    await app.favorites.add.click()
    await app.favorites.edit.text.fill('   ')
    await app.favorites.edit.save.click()
    await expect(app.favorites.edit.text).toBeFocused()
    await expect(app.favorites.edit.hint).toHaveAttribute('role', 'alert')

    await app.favorites.edit.text.fill('蜻蛉')
    await app.favorites.edit.reading.fill('とんぼ')
    await app.favorites.edit.meaning.fill('蜻蜓')
    await app.favorites.edit.save.click()
    await expect(app.favorites.items.first()).toHaveAttribute('data-id', '蜻蛉')

    await app.reopen()
    await expect(app.favorites.item('蜻蛉')).toContainText('蜻蜓')
  })
  test('书里有的词，自动填上书里的意思', async ({ app }) => {
    await app.favorites.add.click()
    await app.favorites.edit.text.fill('羅生門')
    await expect(app.favorites.edit.hint).not.toBeEmpty()
    await app.favorites.edit.save.click()
    await expect(app.favorites.item('羅生門')).toBeVisible()
  })
  test('语法能写用法；存好接着加一条，种类不变；列表里只写意思，用法和例句在详情里', async ({ app, services }) => {
    const f = app.favorites
    const { edit } = f
    await f.add.click()
    await edit.kind('grammar').click()
    await edit.text.fill('〜ざるを得ない')
    await edit.meaning.fill('不得不')
    await edit.usage.fill('接在动词未然形后面，带有不情愿的语气。')
    await edit.extras.click()
    await edit.example.fill('行かざるを得ない。')
    await edit.again.click()
    // 马上是一张空的，种类接着用
    await expect(edit.dialog).toBeVisible()
    await expect(edit.text).toHaveValue('')
    await expect(edit.kind('grammar')).toHaveAttribute('aria-pressed', 'true')
    await edit.text.fill('〜にすぎない')
    await edit.save.click()
    await expect(edit.dialog).toHaveCount(0)

    // 原来在看单词，加的是语法，就换到语法，新加的马上看得见
    await expect(f.kind('grammar')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.items.first()).toHaveAttribute('data-id', '〜にすぎない')
    await expect(f.item('〜ざるを得ない')).toContainText('不得不')
    await expect(f.item('〜ざるを得ない')).not.toContainText('行かざるを得ない。')
    await f.open('〜ざるを得ない')
    await expect(f.detail.root).toContainText('带有不情愿的语气')
    await expect(f.detail.source).toContainText('行かざるを得ない。')
    expect(services.chats).toHaveLength(0)
  })
  test('没写的地方说清楚，详情照样打得开；很长的字不撑破一条', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const f = app.favorites
    await f.columns(2)
    for (const [kind, words] of [
      ['word', 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerk'],
      ['sentence', 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.'],
    ] as const) {
      await f.add.click()
      await f.edit.kind(kind).click()
      await f.edit.text.fill(words)
      await f.edit.save.click()
      await expect(f.edit.dialog).toHaveCount(0)
      const item = f.item(words)
      await expect(item).toContainText(text('favorites', kind === 'word' ? 'noMeaning' : 'noTranslation'))
      expect(await sticksOut(item)).toEqual([])
      await f.open(words)
      expect(await sticksOut(f.detail.root)).toEqual([])
      await f.leave()
    }
  })
})

test.describe('选几条一起做', () => {
  test('一起删除，再一起撤销', async ({ app }) => {
    const names = [await nameAt(app, 0), await nameAt(app, 1)]
    await app.favorites.menu('Select')
    for (const n of names) await app.favorites.item(n).click()
    await expect(app.favorites.pick.count).toContainText('2')
    await app.favorites.pick.remove.click()
    for (const n of names) await expect(app.favorites.item(n)).toHaveCount(0)
    await app.undo.click()
    for (const n of names) await expect(app.favorites.item(n)).toBeVisible()
  })
  test('换了种类以后，前面选的还在，写明有几条没显示；全选只管看得见的；一起删、一起撤销', async ({ app }) => {
    const f = app.favorites
    await f.menu('Select')
    await f.item('瓜実顔').click()
    await f.kind('grammar').click()
    await f.item('〜たまま').click()
    await expect(f.pick.count).toContainText('2')
    await expect(f.pick.count).toContainText(text('favorites', 'pick.hidden', { count: 1 }))
    // 全选只管眼前的，看不见的那一条不动
    await f.pick.all.click()
    await expect(f.pick.count).toContainText('4')
    await f.pick.all.click()
    await expect(f.pick.count).toContainText('1')
    await f.item('〜たまま').click()
    await f.pick.remove.click()
    await expect(f.pick.bar).toHaveCount(0)
    await f.kind('all').click()
    await expect(f.items).toHaveCount(23)
    await expect(f.item('瓜実顔')).toHaveCount(0)
    await app.undo.click()
    await expect(f.items).toHaveCount(25)
  })
  test('一起加上一个新的标签；360 宽的两栏里，勾也不压住字', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const f = app.favorites
    const name = await nameAt(app, 0)
    await f.columns(2)
    await f.menu('Select')
    await f.item(name).click()
    expect(await clearOfText(app)).toEqual([])
    await f.pick.tag.click()
    await f.tag.input.fill('考试')
    await f.tag.input.press('Enter')
    await expect(f.tag.option('考试')).toHaveAttribute('aria-pressed', 'true')
    await f.tag.save.click()
    await expect(f.pick.bar).toHaveCount(0)
    await f.open(name)
    await expect(f.detail.tag('考试')).toBeVisible()
  })
  test('360x800 多选后搜不到结果仍看得到已选和隐藏数，区分退出与清空，并防止误删隐藏项；跨筛选标签与复制也明确提示', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const f = app.favorites
    await f.menu('Select')
    await f.item('瓜実顔').click()
    await expect(f.pick.count).toContainText('1')
    await expect(f.pick.remove).toBeEnabled()

    // 点开搜索后，已选与已隐藏计数仍留在顶栏，退出多选、关闭搜索、清空词三个按钮彼此分开
    await f.searchOpen.click()
    await expect(f.pick.count).toBeVisible()
    await f.search.fill('nomatch-zz9')
    await expect(f.none).toBeVisible()
    await expect(f.items).toHaveCount(0)
    await expect(f.pick.count).toBeVisible()
    await expect(f.pick.count).toContainText('1')
    await expect(f.pick.count).toContainText(text('favorites', 'pick.hidden', { count: 1 }))

    // 验证退出选择、关闭搜索、清空输入三者可见且位于独立位置，互不重叠
    const [exitBox, closeBox, clearBox, countBox] = await Promise.all([f.pick.exit.boundingBox(), f.searchClose.boundingBox(), f.searchClear.boundingBox(), f.pick.count.boundingBox()])
    if (!exitBox || !closeBox || !clearBox || !countBox) throw new Error('多选搜索按钮缺失')
    expect(closeBox.y).toBeGreaterThanOrEqual(exitBox.y + exitBox.height - 2)
    expect(clearBox.x).toBeGreaterThan(closeBox.x + closeBox.width)
    expect(countBox.x).toBeGreaterThanOrEqual(exitBox.x + exitBox.width - 2)

    // 零结果且仅有隐藏项被选中时，明确说明并禁用删除、标签、复制与全选，避免误删隐藏项
    await expect(f.pick.notice).toHaveAttribute('data-state', 'blocked')
    await expect(f.pick.remove).toBeDisabled()
    await expect(f.pick.tag).toBeDisabled()
    await expect(f.pick.copy).toBeDisabled()
    await expect(f.pick.all).toBeDisabled()

    // 点输入框内清空只清搜索词，保持搜索框打开，已选条目重新可见且操作恢复可用
    await f.searchClear.click()
    await expect(f.search).toBeVisible()
    await expect(f.search).toHaveValue('')
    await expect(f.item('瓜実顔')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.pick.notice).toHaveCount(0)
    await expect(f.pick.remove).toBeEnabled()

    // 点关闭搜索退出搜索但保留多选与已选项
    await f.search.fill('nomatch-zz9')
    await expect(f.pick.remove).toBeDisabled()
    await f.searchClose.click()
    await expect(f.search).toHaveCount(0)
    await expect(f.pick.bar).toBeVisible()
    await expect(f.item('瓜実顔')).toHaveAttribute('aria-pressed', 'true')

    // 切到语法且未选语法时，仍保护隐藏项；再选一条语法后，标签、复制和删除明确涵盖隐藏项并支持撤销
    await f.kind('grammar').click()
    await expect(f.pick.notice).toHaveAttribute('data-state', 'blocked')
    await expect(f.pick.remove).toBeDisabled()
    await expect(f.pick.tag).toBeDisabled()
    await expect(f.pick.copy).toBeDisabled()

    await f.item('〜たまま').click()
    await expect(f.pick.notice).toHaveAttribute('data-state', 'mixed')
    await expect(f.pick.tag).toBeEnabled()
    await expect(f.pick.copy).toBeEnabled()
    await expect(f.pick.remove).toBeEnabled()

    // 跨筛选添加标签：弹窗标明包含隐藏项，保存后可见与隐藏项都加上标签
    await f.pick.tag.click()
    await expect(f.tag.dialog).toContainText(text('favorites', 'tag.hiddenNote', { count: 1 }))
    await f.tag.input.fill('跨筛选')
    await f.tag.input.press('Enter')
    await f.tag.save.click()
    await expect(f.pick.bar).toHaveCount(0)
    await f.open('〜たまま')
    await expect(f.detail.tag('跨筛选')).toBeVisible()
    await f.leave()
    await f.kind('word').click()
    await f.open('瓜実顔')
    await expect(f.detail.tag('跨筛选')).toBeVisible()
    await f.leave()

    // 跨筛选复制与删除：提示明确写出含隐藏项，复制内容包含隐藏项，删除后撤销全部恢复
    await page.evaluate(() => {
      const copied: string[] = []
      ;(window as unknown as { __copied?: string[] }).__copied = copied
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            copied.push(value)
          },
        },
      })
    })
    await f.menu('Select')
    await f.item('瓜実顔').click()
    await f.kind('grammar').click()
    await f.item('〜たまま').click()
    await f.pick.copy.click()
    await expect(app.toast).toContainText(text('favorites', 'copiedHidden', { count: 2, hidden: 1 }))
    const copied = await page.evaluate(() => (window as unknown as { __copied?: string[] }).__copied ?? [])
    expect(copied.at(-1)).toContain('瓜実顔')
    expect(copied.at(-1)).toContain('〜たまま')
    await f.pick.remove.click()
    await expect(f.pick.bar).toHaveCount(0)
    await expect(app.toast).toContainText(text('favorites', 'pick.removedHidden', { count: 2, hidden: 1 }))
    await f.kind('all').click()
    await expect(f.items).toHaveCount(23)
    await app.undo.click()
    await expect(f.items).toHaveCount(25)
  })
})

test('标签改名、删除，收藏都还在；能撤销', async ({ app }) => {
  const f = app.favorites
  await f.kind('all').click()
  await f.narrow('动作')
  await expect(f.items).toHaveCount(5)
  await f.menu('Tags')
  await f.tags.names.first().fill('长相')
  await f.tags.remove('动作').click()
  await f.tags.save.click()
  // 正在按它筛的标签没有了，就不筛了，不会变成一条都没有
  await expect(f.items).toHaveCount(25)
  await f.filter.button.click()
  await expect(f.filter.option('长相')).toBeVisible()
  await expect(f.filter.option('动作')).toHaveCount(0)
  await f.filter.done.click()
  await app.undo.click()
  await f.filter.button.click()
  await expect(f.filter.option('外貌')).toBeVisible()
  await expect(f.filter.option('动作')).toBeVisible()
})

test.describe('找', () => {
  test('按种类看，再按字找；找不到时说明，别的种类里有就能换过去', async ({ app }) => {
    const f = app.favorites
    // 打开时先看单词
    await expect(f.kind('word')).toHaveAttribute('aria-pressed', 'true')
    for (const kind of ['sentence', 'grammar', 'word'] as const) {
      await f.kind(kind).click()
      expect(new Set(await kindsOf(app))).toEqual(new Set([kind]))
    }
    await f.find('うりざね')
    await expect(f.items).toHaveCount(1)
    await f.find('たまま')
    await expect(f.none).toBeVisible()
    await f.none.getByTestId(ids.favorites.others).click()
    await expect(f.kind('all')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.items).not.toHaveCount(0)
    await f.find('这个没有')
    await expect(f.none).toBeVisible()
    await expect(f.none.getByTestId(ids.favorites.others)).toHaveCount(0)
  })
  test('原句里的字也找得到，详情保留整句', async ({ app }) => {
    const f = app.favorites
    // 这几个字只在原句里
    await f.find('横たえて')
    await expect(f.item('瓜実顔')).toBeVisible()
    await expect(f.item('瓜実顔')).toHaveAttribute('data-match', 'sentence')
    await expect(f.hint).toHaveText(text('favorites', 'hint.sentence'))
    await f.open('瓜実顔')
    await expect(f.detail.source).toContainText('横たえて')
    await expect(f.detail.source.locator('mark')).toHaveText('瓜実顔')
    await f.leave()
    await expect(f.search).toHaveValue('横たえて')
    // 词本身就有的，不用说明
    await f.find('瓜実顔')
    await expect(f.items.first()).toBeVisible()
    await f.find('うりざねがお')
    await expect(f.hint).toHaveCount(0)
  })
  test('手机上搜索先是一个图标，点开占住标题那一行；返回只收起搜索', async ({ app, page }) => {
    test.skip(!phone(page), '宽屏一直有搜索框')
    const f = app.favorites
    await expect(f.search).toHaveCount(0)
    await f.searchOpen.click()
    await expect(f.search).toBeFocused()
    await f.search.fill('うりざね')
    await expect(f.items).toHaveCount(1)
    await page.goBack()
    await expect(f.search).toHaveCount(0)
    await expect(f.items).toHaveCount(19)
    await expect(f.searchOpen).toBeFocused()
  })
  test('宽屏搜索 prairie 后缩窄到 390px 仍显示搜索词并可直接清空，拉回宽屏也同步', async ({ app, page }) => {
    const f = app.favorites
    await page.setViewportSize({ width: 1180, height: 820 })
    await f.find('prairie')
    await expect(f.search).toHaveValue('prairie')
    const matched = await f.items.count()
    expect(matched).toBeGreaterThan(0)
    expect(matched).toBeLessThan(19)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(f.search).toBeVisible()
    await expect(f.search).toHaveValue('prairie')
    await expect(f.searchClear).toBeVisible()
    await expect(f.items).toHaveCount(matched)

    // 直接在窄屏清空搜索词，筛选立即解除
    await f.searchClear.click()
    await expect(f.search).toHaveValue('')
    await expect(f.items).toHaveCount(19)

    // 再次输入后在宽屏与窄屏间切换，宽屏清空后再缩窄回正常标题栏
    await f.search.fill('prairie')
    await expect(f.items).toHaveCount(matched)
    await page.setViewportSize({ width: 1180, height: 820 })
    await expect(f.search).toBeVisible()
    await expect(f.search).toHaveValue('prairie')
    await f.searchClear.click()
    await expect(f.items).toHaveCount(19)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(f.search).toHaveCount(0)
    await expect(f.searchOpen).toBeVisible()
  })
})

test.describe('来源和先后', () => {
  test('来源和标签分别查找，清空输入后仍按选中的书和标签筛选', async ({ app }) => {
    const f = app.favorites
    await f.kind('all').click()
    const filter = f.filter
    await filter.button.click()
    await expect(filter.searchSource).toHaveCount(0)
    await filter.searchToggle.click()
    await filter.searchSource.fill('十夜')
    await filter.option('夢十夜').click()
    await filter.searchSource.clear()
    await filter.searchSource.fill('动作')
    await filter.option('动作').click()
    await filter.searchSource.clear()
    await filter.searchSource.fill('夢')
    await filter.searchSource.clear()
    await expect(filter.option('夢十夜')).toHaveAttribute('aria-pressed', 'true')
    await expect(filter.option('动作')).toHaveAttribute('aria-pressed', 'true')
    await expect(filter.done).toBeInViewport({ ratio: 1 })
    await filter.done.click()
    await expect(f.items).toHaveCount(4)
  })
  test('书和标签一起用，标题旁边写着哪本书；一样样去掉，或者一次清掉', async ({ app }) => {
    const f = app.favorites
    await f.kind('all').click()
    await f.narrow('夢十夜', '动作')
    await expect(f.filter.button).toHaveAccessibleName(text('favorites', 'source.label', { name: '夢十夜' }))
    await expect(f.filter.chips).toHaveCount(1)
    await expect(f.items).toHaveCount(4)
    await expect(f.kind('all')).toContainText('4')
    await f.filter.chip('动作').click()
    await expect(f.filter.chips).toHaveCount(0)
    const inBook = await f.items.count()
    expect(inBook).toBeGreaterThan(4)
    expect(inBook).toBeLessThan(25)
    await f.narrow('动作')
    await expect(f.items).toHaveCount(4)
    // 同一个标签再点一下就去掉
    await f.narrow('动作')
    await expect(f.items).toHaveCount(inBook)
    await f.filter.button.click()
    await f.filter.reset.click()
    await expect(f.filter.reset).toBeDisabled()
    await expect(f.items).toHaveCount(inBook)
    await f.filter.done.click()
    await expect(f.items).toHaveCount(25)
  })
  test('按着筛选看，看完详情回来，筛的还在；筛到一条都没有时能清掉', async ({ app }) => {
    const f = app.favorites
    await f.kind('all').click()
    await f.narrow('夢十夜', '动作')
    const name = await nameAt(app, 1)
    await f.open(name)
    await expect(f.detail.count).toHaveText('2 / 4')
    await f.leave()
    await expect(f.items).toHaveCount(4)
    await expect(f.details(name)).toBeFocused()
    await f.kind('grammar').click()
    await expect(f.none).toBeVisible()
    await f.reset.click()
    // 清掉的是筛选，正在看哪一种不变
    await expect(f.kind('grammar')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.items).toHaveCount(3)
  })
  test('最近、最早、按书三种先后；关掉再打开还是这样', async ({ app, page }) => {
    const f = app.favorites
    for (const words of ['蜻蛉', '硝子戸']) {
      await f.add.click()
      await f.edit.text.fill(words)
      await f.edit.save.click()
      await expect(f.items.first()).toHaveAttribute('data-id', words)
    }
    expect([await nameAt(app, 0), await nameAt(app, 1)]).toEqual(['硝子戸', '蜻蛉'])
    await f.sortBy('oldest')
    await expect(f.items.last()).toHaveAttribute('data-id', '硝子戸')
    await f.kind('all').click()
    await f.sortBy('book')
    // 每本书都是单词、句子、语法
    await expect.poll(async () => (await kindsOf(app))[0]).toBe('word')
    await app.reopen()
    await f.items.first().waitFor()
    if (phone(page)) {
      await expect(f.sort).toBeHidden()
      await f.display.click()
      await expect(f.phoneOrder('book')).toHaveAttribute('aria-pressed', 'true')
      await f.phoneOrder('recent').click()
      await f.doneDisplay.click()
    } else {
      await expect(f.sort).toHaveAccessibleName(text('favorites', 'order.label', { name: text('favorites', 'order.book') }))
      await f.sort.click()
      await expect(f.order('book')).toHaveAttribute('aria-checked', 'true')
      await f.order('recent').click()
    }
    await expect(f.items.first()).toHaveAttribute('data-id', '硝子戸')
  })
})

test.describe('示例', () => {
  test('只看我的可以恢复，清空示例保留新收藏和笔记', async ({ app }) => {
    const f = app.favorites
    await f.samples('mine')
    await expect(f.none).toBeVisible()
    await f.add.click()
    await f.edit.text.fill('蜻蛉')
    await f.edit.extras.click()
    await f.edit.note.fill('来自今天的阅读')
    await f.edit.save.click()
    await expect(f.item('蜻蛉')).toBeVisible()
    await f.samples('clearSamples')
    await expect(f.items).toHaveCount(1)
    await f.open('蜻蛉')
    await expect(f.detail.note).toHaveText('来自今天的阅读')
    await f.leave()
    await app.undo.click()
    await expect(f.items).toHaveCount(20)
  })
  test('清空示例以后是空的画面，撤销就回来', async ({ app }) => {
    await app.favorites.samples('clearSamples')
    await expect(app.favorites.empty).toBeVisible()
    await expect(app.toast).toContainText(text('favorites', 'samplesCleared'))
    await app.undo.click()
    await expect(app.favorites.item('瓜実顔')).toBeVisible()
  })
})

test.describe('详情', () => {
  test('只有“详情”会打开；看得到书名、原句和译文，这个词标着颜色；能到书里的那一句，退回来详情还开着', async ({ app, page }) => {
    const f = app.favorites
    await f.item('瓜実顔').click({ position: { x: 30, y: 30 } })
    await expect(f.detail.root).toHaveCount(0)
    await f.open('瓜実顔')
    await expect(f.detail.text).toHaveText('瓜実顔')
    await expect(f.detail.meaning).toContainText('瓜子脸')
    await expect(f.detail.source).toContainText('夢十夜')
    await expect(f.detail.source).toContainText('輪郭の柔らかな瓜実顔')
    await expect(f.detail.source).toContainText('女人把长发')
    await expect(f.detail.source.locator('mark')).toHaveText('瓜実顔')
    await expect(app.nav.favorites).toHaveAttribute('aria-current', 'page')
    await f.detail.toBook.click()
    await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0003')
    for (let n = 0; n < 3 && !(await f.root.isVisible()); n++) {
      await page.goBack()
      await page.waitForTimeout(400)
    }
    await expect(f.detail.root).toHaveAttribute('data-id', '瓜実顔')
  })
  test('看完回来，列表在原来的位置，焦点回到那一条；键盘接着能用', async ({ app, page }) => {
    const f = app.favorites
    const name = await nameAt(app, 14)
    await upTo(app, name)
    const before = await top(app, name)
    await f.open(name)
    // 宽屏的旁栏只有关闭，手机上只有返回
    expect((await f.detail.close.count()) + (await f.detail.back.count())).toBe(1)
    await expect(f.root.locator('section[data-full]')).toHaveCount(phone(page) ? 1 : 0)
    // 旁栏打开时列表变窄，点的那一条留在原来的高度
    if (await f.item(name).isVisible()) expect(Math.abs((await top(app, name)) - before)).toBeLessThan(3)
    await f.leave()
    await expect(f.item(name)).toBeInViewport({ ratio: 0.99 })
    expect(Math.abs((await top(app, name)) - before)).toBeLessThan(3)
    await expect(f.details(name)).toBeFocused()
    // 上下键走到旁边的一条，回车打开，Esc 关上
    await page.keyboard.press('ArrowRight')
    const next = await nameAt(app, 15)
    await expect(f.details(next)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(f.detail.root).toHaveAttribute('data-id', next)
    await page.keyboard.press('Escape')
    await expect(f.detail.root).toHaveCount(0)
    await expect(f.details(next)).toBeFocused()
  })
  test('系统的返回、再点一下“收藏”，都先关掉占满画面的详情，不离开收藏', async ({ app, page }) => {
    const f = app.favorites
    const name = await nameAt(app, 9)
    // 首次访问时等书名、读音和译文的字体排好，再量进入详情前的位置。
    await page.evaluate(() => document.fonts.ready)
    await upTo(app, name)
    await expect(f.details(name)).toBeInViewport()
    const before = await top(app, name)
    await f.open(name)
    await page.goBack()
    await expect(f.detail.root).toHaveCount(0)
    await expect(f.root).toBeVisible()
    if (!phone(page)) return
    await f.open(name)
    await app.nav.favorites.click()
    await expect(f.detail.root).toHaveCount(0)
    expect(Math.abs((await top(app, name)) - before)).toBeLessThan(3)
  })
  test('上一条、下一条照列表的先后走，列表跟着；走到头就不能再按，关掉以后停在看到的那一条', async ({ app }) => {
    const f = app.favorites
    await f.open(await nameAt(app, 0))
    await expect(f.detail.previous).toBeDisabled()
    await expect(f.detail.count).toHaveText('1 / 19')
    for (let n = 0; n < 18; n++) await f.detail.next.click()
    await expect(f.detail.count).toHaveText('19 / 19')
    await expect(f.detail.next).toBeDisabled()
    const last = (await f.detail.root.getAttribute('data-id')) ?? ''
    await f.leave()
    await expect(f.items.last()).toHaveAttribute('data-id', last)
    await expect(f.item(last)).toBeInViewport({ ratio: 0.9 })
    await expect(f.details(last)).toBeFocused()
  })
  test('笔记点了铅笔才能改，写着就在存；标签在详情里加', async ({ app, page }) => {
    const f = app.favorites
    await f.open('判然')
    await expect(f.detail.input).toHaveCount(0)
    await f.detail.write.click()
    await expect(f.detail.input).toBeFocused()
    await page.keyboard.type('清楚地。汉字是借来的。')
    // 只是写完了，不关详情
    await page.keyboard.press('Escape')
    await expect(f.detail.root).toBeVisible()
    await expect(f.detail.note).toHaveText('清楚地。汉字是借来的。')
    await expect(f.detail.write).toBeFocused()
    await f.detail.addTag.click()
    await f.tag.input.fill('考试')
    await f.tag.input.press('Enter')
    await f.tag.save.click()
    await expect(f.detail.tag('考试')).toBeVisible()
    await app.reopen()
    await f.open('判然')
    await expect(f.detail.note).toHaveText('清楚地。汉字是借来的。')
    await expect(f.detail.tag('考试')).toBeVisible()
  })
  test('句子写着是整句，语法写着用法，都不套单词的样子', async ({ app }) => {
    const f = app.favorites
    await f.kind('sentence').click()
    await f.open('吾輩は猫である。')
    await expect(f.detail.speak).toHaveCount(0)
    await expect(f.detail.play).toBeVisible()
    await expect(f.detail.source).toContainText('吾輩は猫である。')
    await f.leave()
    await f.kind('grammar').click()
    await f.open('〜たまま')
    await expect(f.detail.speak).toHaveCount(0)
    await expect(f.detail.text).toHaveText('〜たまま')
    await expect(f.detail.source.locator('mark')).toHaveText('たまま')
  })
  test('在详情里取消收藏：列表留在原来的地方，焦点给旁边的一条', async ({ app }) => {
    const f = app.favorites
    const name = await nameAt(app, 10)
    const near = await nameAt(app, 9)
    await upTo(app, name)
    await f.open(name)
    await f.detail.more.click()
    await f.menuItem('Remove').click()
    await expect(f.detail.root).toHaveCount(0)
    await expect(f.item(name)).toHaveCount(0)
    await expect(f.item(near)).toBeInViewport()
    await expect(f.root.locator('[data-key]:focus')).toBeVisible()
    await app.undo.click()
    await expect(f.item(name)).toBeInViewport()
  })
})

test.describe('栏数', () => {
  test('第一次打开：手机一栏，iPad 和电脑两栏；自己选过的，关掉再打开还在，换种类也不变', async ({ app, page }) => {
    const f = app.favorites
    await f.items.first().waitFor()
    expect(await f.widths()).toHaveLength(phone(page) ? 1 : 2)
    await expect(f.display).toHaveText('')
    await expect(f.display).toHaveAccessibleName(text('favorites', phone(page) ? 'display.settingsTitle' : 'display.title'))
    await expect(f.columnButtons).toHaveCount(0)
    const most = phone(page) ? 2 : 3
    await f.columns(most)
    expect(await f.widths()).toHaveLength(most)
    for (const kind of ['sentence', 'all'] as const) {
      await f.kind(kind).click()
      expect(await f.widths()).toHaveLength(most)
    }
    await app.reopen()
    await f.items.first().waitFor()
    expect(await f.widths()).toHaveLength(most)
    await f.columns(1)
    expect(await f.widths()).toHaveLength(1)
  })

  test('手机按相邻来源分册，宽屏多列保持连续网格', async ({ app, page }) => {
    const f = app.favorites
    await f.add.click()
    await f.edit.text.fill('蜻蛉')
    await f.edit.save.click()
    await expect(f.items).toHaveCount(20)
    for (const [columns, rows] of phone(page)
      ? ([
          [1, 20],
          [2, 10],
        ] as const)
      : ([
          [2, 10],
          [3, 7],
        ] as const)) {
      await f.columns(columns)
      if (phone(page) && columns === 2) {
        const count = await f.root.locator('ul[data-columns]').evaluateAll((groups) => groups.reduce((n, g) => n + Math.ceil(g.children.length / 2), 0))
        await expect.poll(f.rows).toBe(count)
      } else await expect.poll(f.rows).toBe(rows)
    }
    const list = f.root.locator('[data-scroller]')
    if (phone(page)) {
      await expect(list.locator('h2').filter({ hasText: '夢十夜' }).first()).toBeVisible()
      await expect(f.item('瓜実顔').locator('.context')).toHaveCount(0)
      return
    }
    await expect(list.locator('ul[data-columns]')).toHaveCount(1)
    await expect(list.locator('h2,h3,header')).toHaveCount(0)
    await expect(f.item('瓜実顔')).not.toContainText('輪郭')
  })

  test('360 宽的两栏、820 宽的三栏：读音在单词上面，喇叭在右上角，详情在右下角，按得准，都不压着字', async ({ app, page }) => {
    const small = phone(page)
    await page.setViewportSize(small ? { width: 360, height: 800 } : { width: 820, height: 1180 })
    const f = app.favorites
    await f.columns(small ? 2 : 3)
    const widths = await f.widths()
    expect(widths).toHaveLength(small ? 2 : 3)
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(small ? 144 : 199)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
    const row = f.row('瓜実顔')
    // 字占的地方，不算同一行后面空着的
    const boxOf = (x: Locator) =>
      x.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const { x, y, right, bottom } = el.matches('li,button') ? el.getBoundingClientRect() : range.getBoundingClientRect()
        return { x, y, right, bottom }
      })
    const [card, reading, word, meaning, speak, details] = await Promise.all([row, row.locator('.reading'), row.locator('.word'), row.locator('.gloss'), f.speak('瓜実顔'), f.details('瓜実顔')].map(boxOf))
    if (!card || !reading || !word || !meaning || !speak || !details) throw new Error('少了一样')
    // 量的是字的范围，WebKit 会差半个像素
    expect(reading.bottom).toBeLessThanOrEqual(word.y + 2)
    expect(word.bottom).toBeLessThanOrEqual(meaning.y + 1)
    for (const button of [f.speak('瓜実顔'), f.details('瓜実顔')]) expect(await reach(button)).toBeGreaterThanOrEqual(44)
    expect(speak.x).toBeGreaterThanOrEqual(word.right - 1)
    expect(details.y).toBeGreaterThanOrEqual(speak.bottom - 1)
    for (const b of [speak, details]) {
      expect(b.y).toBeGreaterThanOrEqual(card.y - 1)
      // 喇叭的图标和字对齐，外面空的一圈伸出去一点
      expect(b.right).toBeLessThanOrEqual(card.right + 8)
      expect(b.bottom).toBeLessThanOrEqual(card.bottom + 1)
    }
    await f.speak('瓜実顔').click()
    await expect(app.toast).toContainText(text('player', 'speech.why.key'))
    expect(await app.heard()).toEqual([])
    await expect(f.detail.root).toHaveCount(0)
  })

  test('在最上面换栏数，列表不跳；滚下去以后换，眼前的那一条还在眼前', async ({ app, page }) => {
    const f = app.favorites
    const first = await nameAt(app, 0)
    const before = await top(app, first)
    const others = phone(page) ? [2, 1] : [3, 1, 2]
    for (const n of others) {
      await f.columns(n)
      await expect.poll(async () => Math.abs((await top(app, first)) - before)).toBeLessThan(3)
    }
    const name = await nameAt(app, 12)
    await upTo(app, name)
    // 等记住了停在哪里
    await page.waitForTimeout(300)
    for (const n of others) {
      await f.columns(n)
      await expect(f.item(name)).toBeInViewport()
    }
  })

  test('旁边开着详情时放不下就少排，关掉回到选的栏数，位置和焦点都还在', async ({ app, page }) => {
    test.skip(phone(page), '手机的详情是整屏的')
    await page.setViewportSize({ width: 1180, height: 820 })
    const f = app.favorites
    await f.columns(3)
    const three = await f.widths()
    expect(three).toHaveLength(3)
    const name = await nameAt(app, 10)
    await upTo(app, name)
    const before = await top(app, name)
    await f.open(name)
    expect(await f.widths()).toHaveLength(2)
    expect(Math.abs((await top(app, name)) - before)).toBeLessThan(3)
    // 选的还是三栏，看得出来关掉以后会回来
    await f.display.click()
    await expect(f.column(2)).toHaveAttribute('aria-pressed', 'true')
    await expect(f.column(3)).toHaveAccessibleName(text('favorites', 'columns.kept', { name: text('favorites', 'columns.3') }))
    await f.column(3).click()
    await expect(app.toast).toContainText(text('favorites', 'columns.laterClose', { count: 3 }))
    await page.keyboard.press('Escape')
    await expect(f.displayPage).toBeHidden()
    expect(await f.widths()).toHaveLength(2)
    await f.leave()
    expect(await f.widths()).toEqual(three)
    await expect.poll(async () => Math.abs((await top(app, name)) - before)).toBeLessThan(3)
    await expect(f.details(name)).toBeFocused()
  })

  test('开始选多条时字一点都不动，勾不压住字，退出以后栏数、种类和位置都还在', async ({ app, page }) => {
    const f = app.favorites
    const most = phone(page) ? 2 : 3
    await f.columns(most)
    const name = await nameAt(app, 9)
    await upTo(app, name)
    // 眼前的每一条，字都在原来的地方
    const place = () =>
      f.items.evaluateAll((list) =>
        list
          .filter((row) => row.getBoundingClientRect().top > 130 && row.getBoundingClientRect().bottom < innerHeight - 160)
          .flatMap((row) => [row.querySelector('.word'), row.querySelector('.gloss')].map((x) => x && [(row as HTMLElement).dataset.id, ...['x', 'y', 'width', 'height'].map((k) => Math.round((x.getBoundingClientRect() as unknown as Record<string, number>)[k] ?? 0))].join(' '))),
      )
    const before = await place()
    expect(before.length).toBeGreaterThan(4)
    // 从这一条的菜单开始选，不用滚回最上面
    await f.item(name).click({ button: 'right' })
    await f.menuItem('Select').click()
    await expect(f.pick.bar).toBeVisible()
    await expect(f.item(name)).toHaveAttribute('aria-pressed', 'true')
    await expect(f.menuItem('Select')).toHaveCount(0)
    await expect(f.item(name)).toBeFocused()
    expect(await f.widths()).toHaveLength(most)
    await expect.poll(place).toEqual(before)
    expect(await clearOfText(app)).toEqual([])
    const now = await top(app, name)
    await page.keyboard.press('Escape')
    await expect(f.pick.bar).toHaveCount(0)
    expect(await f.widths()).toHaveLength(most)
    await expect(f.kind('word')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Math.abs((await top(app, name)) - now)).toBeLessThan(3)
    await expect(f.details(name)).toBeFocused()
  })
})

test('转过屏幕、窗口拉窄：接着看同一条，正在写的笔记不丢，回来还在原处', async ({ app, page }) => {
  const f = app.favorites
  await page.setViewportSize({ width: 1180, height: 820 })
  const name = await nameAt(app, 12)
  await upTo(app, name)
  await f.open(name)
  await f.detail.write.click()
  await page.keyboard.type('写到一半')
  for (const [width, height, beside] of [
    [820, 1180, true],
    [740, 900, true],
    [739, 900, false],
    [390, 844, false],
    [1180, 820, true],
    [700, 900, false],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(beside ? f.detail.close : f.detail.back).toBeVisible()
    await expect(f.detail.root).toHaveAttribute('data-id', name)
    await expect(f.detail.input).toHaveValue('写到一半')
    await expect(f.detail.input).toBeFocused()
  }
  await f.leave()
  await expect(f.item(name)).toBeInViewport()
  await expect(f.details(name)).toBeFocused()
  await f.open(name)
  await expect(f.detail.note).toHaveText('写到一半')
})
test('没开详情时转过屏幕，眼前的那一条还在眼前；手机和宽屏的栏数各记各的', async ({ app, page }) => {
  const f = app.favorites
  await page.setViewportSize({ width: 820, height: 1180 })
  await f.columns(3)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await f.widths()).length).toBe(1)
  // 刚转过来的半秒多里还在看着那一条停稳。测试里的滚动不是手指滚的，要等它看完
  await page.waitForTimeout(700)
  const name = await nameAt(app, 12)
  await upTo(app, name)
  await page.waitForTimeout(300)
  // 宽的时候整张列表都在眼前，转回来还在刚才那一条
  for (const [width, height, columns] of [
    [820, 1180, 3],
    [1180, 820, 3],
    [390, 844, 1],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => (await f.widths()).length).toBe(columns)
    await expect(f.item(name)).toBeInViewport()
    await page.waitForTimeout(300)
  }
})

test('宽屏显示设置在同一个浮层，改动即时生效，独立记住每种栏数的原句', async ({ app, page }) => {
  const f = app.favorites
  await page.setViewportSize({ width: 1440, height: 900 })
  const row = f.item('瓜実顔')
  await expect(row.locator('.reading')).toBeVisible()
  const height = await row.evaluate((el) => el.clientHeight)
  await f.display.click()
  await expect(f.columnButtons).toHaveCount(3)
  await expect(f.doneDisplay).toHaveCount(0)
  await f.compact.click()
  await expect.poll(() => row.evaluate((el) => el.clientHeight)).toBeLessThan(height)
  await f.showReading.click()
  await f.showMeaning.click()
  await f.showTags.click()
  await expect(row.locator('.reading,.meaning')).toHaveCount(0)
  await f.showQuote.click()
  await expect(row.locator('.context mark')).toHaveText('瓜実顔')
  await f.column(3).click()
  await expect(row.locator('.context')).toHaveCount(0)
  await f.column(1).click()
  await expect(row.locator('.context')).toBeVisible()
  await f.showQuote.click()
  await expect(row.locator('.context')).toHaveCount(0)
  await expect(row.locator('.badge')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(f.displayPage).toBeHidden()
  await app.reopen()
  await expect(row.locator('.word')).toBeVisible()
  await expect(row.locator('.reading,.meaning,.context')).toHaveCount(0)
  await f.columns(2)
  await expect(row.locator('.context')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(row.locator('.gloss')).toBeVisible()
  await expect(row.locator('.reading')).toBeVisible()
})

test('手机显示设置：隐藏释义保留原句与详情，两种栏数独立记住摘要', async ({ app, page }) => {
  test.skip(!phone(page), '手机收藏')
  const f = app.favorites
  await page.setViewportSize({ width: 360, height: 800 })
  const row = f.item('瓜実顔')
  await expect(row.locator('.context mark')).toHaveText('瓜実顔')
  await f.display.click()
  await f.showMeaning.click()
  await f.compact.click()
  await f.doneDisplay.click()
  await expect(row.locator('.gloss')).toHaveCount(0)
  await expect(row.locator('.context')).toBeVisible()
  await f.open('瓜実顔')
  await expect(f.detail.source).toContainText('横たえて')
  await f.leave()
  await f.columns(2)
  await expect(row.locator('.context')).toHaveCount(0)
  await f.display.click()
  await f.showQuote.click()
  await f.doneDisplay.click()
  await expect(row.locator('.context')).toBeVisible()
  await app.reopen()
  await expect(row.locator('.gloss')).toHaveCount(0)
  await expect(row.locator('.context')).toBeVisible()
  await f.columns(1)
  await expect(row.locator('.context')).toBeVisible()
})

test('重点复习：提示条停在两个判定按钮上面，不盖住它们', async ({ app }) => {
  const f = app.favorites
  await f.conceal.click()
  await f.reviewFlag('瓜実顔').click()
  await f.item('判然').click({ button: 'right' })
  await f.menuItem('Remove').click()
  await expect(app.toast).toBeVisible()
  await f.focusReview.click()
  await expect
    .poll(async () => {
      const [notice, button] = await Promise.all([app.toast.boundingBox(), f.reviewKnown.boundingBox()])
      return !!notice && !!button && notice.y + notice.height + 8 <= button.y
    })
    .toBe(true)
})
