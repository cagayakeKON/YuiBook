import { ids } from '../../../apps/web/src/testids.ts'
import { GOOD } from '../../fakes/services.ts'
import { wordsOf } from '../../fakes/writer.ts'
import { expect, test, text } from '../test.ts'

test.describe('查书里有的', () => {
  test('查到以后能收藏，也能到书里去看', async ({ app }) => {
    await app.start('/lookup')
    await app.lookup.ask('羅生門')
    await expect(app.lookup.result).toHaveAttribute('data-id', '羅生門')
    await expect(app.lookup.meaning).not.toBeEmpty()
    await expect(app.lookup.places.first()).toBeVisible()
    const excerpt = app.lookup.result.getByTestId(ids.favorites.detailSource)
    await expect(excerpt).toHaveCount(1)
    const original = await excerpt.locator('q').innerText()
    expect(original).toBeTruthy()
    await expect(app.lookup.result.locator('p,q').filter({ hasText: original })).toHaveCount(1)
    await app.lookup.save.click()
    await expect(app.lookup.save).toHaveAttribute('aria-pressed', 'true')
    await app.lookup.toBook()
    // 阅读画面准备时去改查询的画面，会互相打断，等满 5 秒才出来
    await expect(app.reader.root).toHaveAttribute('data-id', 'rasho', { timeout: 3000 })

    await app.start('/favorites')
    await expect(app.favorites.item('羅生門')).toBeVisible()
  })
  test('点结果里的一个词，再点一下看它自己，后退一层层回来', async ({ app }) => {
    await app.start('/lookup')
    await app.lookup.openPreset('sentence')
    const first = (await app.lookup.result.getAttribute('data-id')) ?? ''
    await app.lookup.part(0).click()
    await expect(app.lookup.partDetail).toBeVisible()
    await app.lookup.back.click()
    await expect(app.lookup.home).toBeVisible()
    await expect(app.lookup.history(first)).toBeVisible()
  })
})

test.describe('还没有连接 AI', () => {
  test('查书里没有的，说明原因，可以自己写一条', async ({ app }) => {
    await app.start('/lookup')
    await app.lookup.ask('蜻蛉')
    await expect(app.lookup.error).toBeVisible()
    await expect(app.lookup.error).not.toContainText('名残')
    await expect(app.lookup.error).toContainText(text('lookup', 'error.notConnected'))
    // 查的字还在输入框里，改一改就能再查
    await expect(app.lookup.input).toHaveValue('蜻蛉')

    await app.lookup.write.click()
    await expect(app.favorites.edit.text).toHaveValue('蜻蛉')
    await app.favorites.edit.meaning.fill('蜻蜓')
    await app.favorites.edit.save.click()

    await expect(app.lookup.result).toHaveAttribute('data-id', '蜻蛉')
    await expect(app.lookup.meaning).toHaveText('蜻蜓')
    if (app.lookup.phone) await app.lookup.newSearch.click()
    await expect(app.lookup.input).toHaveValue('')
  })
  test('图片也一样；打不开的图片说一声', async ({ app, page }) => {
    await app.start('/lookup')
    await app.lookup.imageFile.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('不是图片') })
    await expect(app.toast).toContainText(text('common', 'message.badImage'))

    const picture = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 60, height: 40 }).toDataURL('image/png').split(',')[1] ?? '')
    await app.lookup.selectImage({ name: 'ok.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') })
    await expect(app.lookup.error).toBeVisible()
  })
  test('接着问：准备好的问题有回答，自己写的说明还不能答', async ({ app }) => {
    await app.start('/lookup')
    await app.lookup.openPreset('word')
    await app.lookup.suggestions.first().click()
    await expect(app.lookup.answers.first()).toHaveAttribute('data-state', 'done')
    await app.lookup.question.fill('还有别的读法吗')
    await app.lookup.askMore.click()
    await expect(app.lookup.answers.nth(1)).toHaveAttribute('data-state', 'error')
    await expect(app.lookup.question).toHaveValue('还有别的读法吗')
  })
})

test('新查询和追问都拦截空白，放大图片不发请求', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/lookup')
  await app.lookup.input.fill('  \n  ')
  if (app.lookup.phone) await expect(app.lookup.submit).toHaveCount(0)
  else await expect(app.lookup.submit).toBeDisabled()
  await app.lookup.input.press('Enter')
  await expect(app.lookup.home).toBeVisible()
  await app.lookup.input.fill('')
  await app.lookup.openPreset('image')
  await app.lookup.zoom.click()
  await expect(app.lookup.enlarged).toBeVisible()
  await app.lookup.zoomClose.click()
  await app.lookup.imageLine.first().click()
  await app.speech.ai.click()
  await expect.poll(() => app.heard()).toEqual(['AI 0.0'])
  expect(services.said[0]?.input).toBe('本日は都合により臨時休業いたします。')
  await expect(app.mini.bar).toBeHidden()
  await app.lookup.question.fill('   ')
  await expect(app.lookup.askMore).toBeDisabled()
  await app.lookup.question.press('Enter')
  await expect(app.lookup.answers).toHaveCount(0)
  expect(services.chats).toHaveLength(0)
})

test('独立查询首页没有示例入口，输入原文仍能离线查到四种预置内容', async ({ app, services }) => {
  await app.start('/lookup')
  await app.goOffline(true)
  await expect(app.lookup.home).not.toContainText(/名残|腑に落ちない|half a mind|臨時休業/)
  for (const kind of ['word', 'phrase', 'sentence', 'image'] as const) {
    await app.lookup.openPreset(kind)
    await expect(app.lookup.meaning).not.toBeEmpty()
    await app.lookup.back.click()
  }
  expect(services.chats).toHaveLength(0)
})

test('查过的：删一条、清空，都能撤销', async ({ app }) => {
  await app.start('/lookup')
  for (const q of ['女', '髪']) {
    await app.lookup.ask(q)
    await expect(app.lookup.result).toHaveAttribute('data-id', q)
    await app.lookup.back.click()
  }
  if (app.lookup.phone) {
    await app.lookup.options.click()
    await app.lookup.manage.click()
  }
  await app.lookup.historyRemove('女').click()
  await expect(app.lookup.history('女')).toHaveCount(0)
  if (!app.lookup.phone) await expect(app.lookup.historyClear).toHaveCount(0)
  await app.undo.click()
  await expect(app.lookup.history('女')).toBeVisible()
  await app.lookup.historyClear.click()
  if (app.lookup.phone) await app.lookup.confirmClear.click()
  await expect(app.lookup.historyItems).toHaveCount(0)
  await app.undo.click()
  await expect(app.lookup.historyItems).toHaveCount(2)
})

test('读书的时候查，开在旁边，关掉还在原来那一句', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.seeDetails('c001-0001', 1)
  await reader.showHeader()
  await reader.openLookUp()
  await expect(app.lookup.sheet).toBeVisible()
  await expect(app.lookup.input).toBeVisible()
  await expect(app.lookup.home).not.toContainText('名残')
  await app.lookup.ask('瓜実顔')
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  await app.lookup.close.click()
  await expect(app.lookup.sheet).toBeHidden()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0001')
})

test('书内查询保留刚查的记录，首页和未查到时都不显示示例', async ({ app }) => {
  const reader = await app.openBook('oz')
  await reader.showHeader()
  await reader.openLookUp()
  const q = app.lookup
  await q.ask('瓜実顔')
  await expect(q.result).toHaveAttribute('data-id', '瓜実顔')
  await q.back.click()
  await expect(q.history('瓜実顔')).toBeVisible()
  await expect(q.home).not.toContainText(/名残|腑に落ちない|half a mind|臨時休業/)
  await q.ask('蜻蛉')
  await expect(q.error).toContainText(text('lookup', 'error.notConnected'))
  await expect(q.error).not.toContainText('名残')
  await q.back.click()
  await q.input.clear()
  await q.history('瓜実顔').click()
  await expect(q.result).toHaveAttribute('data-id', '瓜実顔')
})

/** 退一步。左上角的箭头和浏览器的返回，结果要一样 */
for (const way of ['箭头', '浏览器的返回'] as const) {
  test.describe(`用${way}，从哪里点进来就退回哪里`, () => {
    test('阅读时点一个词，退回刚才那一句，解释还开着', async ({ app, page }) => {
      const reader = await app.openBook('yume')
      await reader.seeDetails('c001-0003', 0)
      await reader.pickWord('女')
      await reader.wordLink('女').click()
      await expect(app.lookup.result).toHaveAttribute('data-id', '女')

      await (way === '箭头' ? app.lookup.back.click() : page.goBack())

      await expect(app.lookup.sheet).toBeHidden()
      await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0003')
    })
    test('选中一段去问，退回书里', async ({ app, page }) => {
      const reader = await app.openBook('yume')
      await reader.select('c001-0003', 0, 2)
      await reader.selection.ask.click()
      await expect(app.lookup.error).toBeVisible()
      // 选区还留着的话，过一会儿又会当成刚选中，在面板后面多开一层
      await expect.poll(() => page.evaluate(() => getSelection()?.isCollapsed)).toBe(true)

      await (way === '箭头' ? app.lookup.back.click() : page.goBack())

      await expect(app.lookup.sheet).toBeHidden()
      await expect(reader.root).toBeVisible()
    })
    test('收藏里没有，去查一下，退回收藏，要找的字还在', async ({ app, page }) => {
      await app.start('/favorites')
      await app.favorites.find('蜻蛉')
      await app.favorites.lookUp.click()
      await expect(app.lookup.error).toBeVisible()

      await (way === '箭头' ? app.lookup.back.click() : page.goBack())

      await expect(app.favorites.none).toBeVisible()
      await expect(app.favorites.search).toHaveValue('蜻蛉')
    })
    test('读书时自己打开查询打的字，先退回查询首页，不会一下子关掉', async ({ app, page }) => {
      const reader = await app.openBook('yume')
      await reader.showHeader()
      await reader.openLookUp()
      await app.lookup.ask('瓜実顔')
      await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')

      await (way === '箭头' ? app.lookup.back.click() : page.goBack())

      await expect(app.lookup.sheet).toBeVisible()
      await expect(app.lookup.home).toBeVisible()
    })
  })
}
test('点词看过以后，再自己打开查询，是从首页开始的', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.seeDetails('c001-0003', 0)
  await reader.pickWord('女')
  await reader.wordLink('女').click()
  await app.lookup.close.click()
  await expect(app.lookup.sheet).toBeHidden()

  await reader.showHeader()
  await reader.openLookUp()

  await expect(app.lookup.home).toBeVisible()
})

test.describe('桌面独立查询扉页', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', isMobile: false, hasTouch: false })

  test('精选书摘只在主动退出停稳的正文后选一次，查询不发请求', async ({ app, services, page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    await app.settings.go('models')
    await app.settings.quotes.click()
    await app.settings.dismiss()
    const reader = await app.openBook('yume')
    await expect(reader.text).toBeVisible()
    // 新书先显示扉页。真正翻到正文停稳才是一次有效的阅读。
    await reader.nextPage.first().click()
    await expect.poll(() => reader.firstInView()).toBeTruthy()
    await page.waitForTimeout(2500)
    expect(services.chats).toHaveLength(0)
    await reader.showHeader()
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect.poll(() => services.chats.length).toBe(1)
    const first = services.chats.at(0)
    if (!first) throw Error('missing request')
    const candidates: string[] = JSON.parse(wordsOf(first))
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates.length).toBeLessThanOrEqual(6)
    expect(Array.from(candidates.join('')).length).toBeLessThanOrEqual(600)
    await app.nav.lookup.click()
    await expect(app.lookup.home).toBeVisible()
    await expect(app.lookup.quote).toContainText(candidates[0] ?? '')
    await app.reopen()
    await expect(app.lookup.quote).toContainText(candidates[0] ?? '')
    expect(services.chats).toHaveLength(1)
  })
  test('默认不发起书摘请求，切换书籍和调整窗口宽度都不显示查询示例', async ({ app, page, services }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await app.start('/lookup')
    const { quote, input } = app.lookup
    await expect(quote).toBeHidden()
    await expect(app.lookup.home).not.toContainText('名残')
    await input.fill('名残')
    await page.setViewportSize({ width: 1239, height: 820 })
    await expect(quote).toBeHidden()
    await expect(input).toHaveValue('名残')
    await expect(app.lookup.home).not.toContainText('臨時休業')
    await page.setViewportSize({ width: 1240, height: 820 })
    await expect(quote).toBeHidden()
    await expect(input).toHaveValue('名残')
    await input.clear()

    await app.nav.shelf.click()
    await app.shelf.spine('alice').click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'alice')
    await app.nav.lookup.click()
    await expect(quote).toBeHidden()
    await expect(app.lookup.home).toBeVisible()
    await expect(app.lookup.home).not.toContainText('名残')
    await app.lookup.openPreset('word')
    await expect(quote).toBeHidden()
    await app.lookup.back.click()
    await expect(app.lookup.history('名残')).toBeVisible()
    await expect(app.lookup.home).not.toContainText('臨時休業')
    await expect(quote).toBeHidden()
    expect(services.chats).toHaveLength(0)
  })
})

test('移动设备宽于桌面断点时保留查询输入和筛选，不显示查询示例', async ({ app, page }) => {
  await page.setViewportSize({ width: 1366, height: 1024 })
  await app.start('/lookup')
  await expect(app.lookup.input).toBeVisible()
  await expect(app.lookup.language).toBeVisible()
  await expect(app.lookup.home.getByTestId(ids.lookup.source)).toBeVisible()
  await expect(app.lookup.home).not.toContainText('名残')
  await expect(app.lookup.quote).toBeHidden()
})

test('独立查询：输入实时筛选本机历史、Shift+Enter 换行、Enter 提交且不发额外请求', async ({ app, services }) => {
  await app.start('/lookup')
  for (const q of ['女', '髪', '羅生門', '瓜実顔']) {
    await app.lookup.ask(q)
    await expect(app.lookup.result).toHaveAttribute('data-id', q)
    await app.lookup.back.click()
  }
  await expect(app.lookup.home).toBeVisible()
  // 手机返回保留搜索内容。清空输入后直接显示完整日期分组。
  if (app.lookup.phone) {
    await expect(app.lookup.input).toHaveValue('瓜実顔')
    await app.lookup.searchClear.click()
  }
  if (await app.lookup.historyAll.isVisible()) {
    await expect(app.lookup.historyItems).toHaveCount(3)
    await app.lookup.input.fill('羅生')
    await expect(app.lookup.historyItems).toHaveCount(1)
    await expect(app.lookup.history('羅生門')).toBeVisible()
    await app.lookup.historyAll.click()
    await expect(app.lookup.historyView).toBeVisible()
    await app.lookup.back.click()
    await expect(app.lookup.input).toHaveValue('羅生')
    await app.lookup.input.fill('找不到的词')
    await expect(app.lookup.historyEmpty).toBeVisible()
  } else {
    await expect(app.lookup.historyItems).toHaveCount(4)
    await app.lookup.input.fill('羅生')
    await expect(app.lookup.historyItems).toHaveCount(1)
    await expect(app.lookup.history('羅生門')).toBeVisible()
    await app.lookup.input.fill('找不到的词')
    await expect(app.lookup.historyEmpty).toBeVisible()
  }
  // Shift+Enter 插入换行不提交，Enter 直接提交查询
  await app.lookup.input.fill('瓜実顔')
  await app.lookup.input.press('Shift+Enter')
  await expect(app.lookup.home).toBeVisible()
  await app.lookup.input.fill('瓜実顔')
  await app.lookup.input.press('Enter')
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  // 宽屏在结果页保留右侧历史栏并高亮当前项，可直接切换历史条目
  if (await app.lookup.history('瓜実顔').isVisible()) {
    await expect(app.lookup.history('瓜実顔')).toHaveAttribute('aria-current', 'true')
    await app.lookup.history('羅生門').click()
    await expect(app.lookup.result).toHaveAttribute('data-id', '羅生門')
    await expect(app.lookup.history('羅生門')).toHaveAttribute('aria-current', 'true')
  }
  expect(services.chats).toHaveLength(0)
})

test('独立查询：同一张图片可重复选择，没有密钥时句子词块提示设置', async ({ app, page }) => {
  await app.start('/lookup')
  const picture = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 60, height: 40 }).toDataURL('image/png').split(',')[1] ?? '')
  const file = { name: 'same.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') }
  await app.lookup.selectImage(file)
  await expect(app.lookup.error).toBeVisible()
  await app.lookup.back.click()
  await expect(app.lookup.home).toBeVisible()
  await app.lookup.selectImage(file)
  await expect(app.lookup.error).toBeVisible()
  await app.lookup.back.click()

  await app.lookup.openPreset('sentence')
  await expect(app.lookup.tokenSpeak.first()).toBeVisible()
  await app.lookup.tokenSpeak.first().click()
  await expect(app.toast).toContainText(text('player', 'speech.why.key'))
  expect(await app.heard()).toEqual([])
})

test('图片用一次请求解释，逐句进详情，词与整句独立收藏，回看不重查', async ({ app, page, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/lookup')
  const q = app.lookup
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1] ?? '')
  await q.selectImage({ name: 'text.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(q.result).toHaveAttribute('data-state', 'done')
  await expect(q.imageOpen).toContainText('本日休業')
  await q.imageSave.click()
  await expect(q.imageSave).toHaveAttribute('aria-pressed', 'true')
  await expect(q.save).toHaveAttribute('aria-pressed', 'false')
  await q.imageOpen.click()
  await expect(q.result).toHaveAttribute('data-kind', 'sentence')
  await expect(q.save).toHaveAttribute('aria-pressed', 'true')
  await q.studyTab('sentence').click()
  await expect(q.syntaxPiece).toHaveCount(2)
  await q.syntaxPiece.first().click()
  await expect(q.syntaxDetail).toContainText('表示时间')
  await q.sourceImage.click()
  await expect(q.enlarged.locator('img')).toBeVisible()
  await q.zoomClose.click()
  await q.studyTab('words').click()
  await q.partSave.first().click()
  await expect(q.partSave.first()).toHaveAttribute('aria-pressed', 'true')
  await q.back.click()
  await expect(q.imageSave).toHaveAttribute('aria-pressed', 'true')
  await q.back.click()
  await app.reopen()
  await q.historyItems.first().click()
  await expect(q.result).toHaveAttribute('data-kind', 'sentence')
  await expect(q.sourceImage).toBeVisible()
  expect(services.chats).toHaveLength(1)
})
test('手动纠正分类只在明确点击时发送一次，语法可单独收藏', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/lookup')
  const q = app.lookup
  await q.ask('行こう')
  await expect(q.result).toHaveAttribute('data-kind', 'word')
  await expect(q.result).toHaveAttribute('data-state', 'done')
  await q.more.click()
  expect(services.chats).toHaveLength(1)
  await q.changeKind('sentence').click()
  await expect(q.result).toHaveAttribute('data-kind', 'sentence')
  await expect(q.result).toHaveAttribute('data-state', 'done')
  await q.studyTab('grammar').click()
  await q.grammarSave.first().click()
  await expect(q.grammarSave.first()).toHaveAttribute('aria-pressed', 'true')
  expect(services.chats).toHaveLength(2)
})
