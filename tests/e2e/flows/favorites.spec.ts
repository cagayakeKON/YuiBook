import { ids } from '@yuibook/web/src/testids.ts'
import { expect, test, text } from '../test.ts'

test.beforeEach(({ app }) => app.start('/favorites'))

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
})

test.describe('选几条一起做', () => {
  test('一起删除，再一起撤销', async ({ app }) => {
    const names = await Promise.all([0, 1].map((n) => app.favorites.items.nth(n).getAttribute('data-id')))
    await app.favorites.menu('Select')
    for (const n of names) await app.favorites.item(n ?? '').click()
    await expect(app.favorites.pick.count).toContainText('2')
    await app.favorites.pick.remove.click()
    for (const n of names) await expect(app.favorites.item(n ?? '')).toHaveCount(0)
    await app.undo.click()
    for (const n of names) await expect(app.favorites.item(n ?? '')).toBeVisible()
  })
  test('一起加上一个新的标签', async ({ app, page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const name = (await app.favorites.items.first().getAttribute('data-id')) ?? ''
    await app.favorites.menu('Select')
    await app.favorites.item(name).click()
    // 窄屏变成单栏时，勾选框也不能挤到第一个词的字上。
    expect(
      await app.favorites.item(name).evaluate((row) => {
        const [check, word] = row.children
        return !!check && !!word && check.getBoundingClientRect().right < word.getBoundingClientRect().left
      }),
    ).toBe(true)
    await app.favorites.pick.tag.click()
    await app.favorites.tag.input.fill('考试')
    await app.favorites.tag.input.press('Enter')
    await expect(app.favorites.tag.option('考试')).toHaveAttribute('aria-pressed', 'true')
    await app.favorites.tag.save.click()
    await expect(app.favorites.item(name)).toContainText('考试')
  })
})

test('标签改名、删除，收藏都还在；能撤销', async ({ app }) => {
  const count = await app.favorites.items.count()
  await app.favorites.menu('Tags')
  await app.favorites.tags.names.first().fill('长相')
  await app.favorites.tags.remove('动作').click()
  await app.favorites.tags.save.click()
  await expect(app.favorites.root).toContainText('长相')
  await expect(app.favorites.root).not.toContainText('动作')
  await expect(app.favorites.items).toHaveCount(count)
  await app.undo.click()
  await expect(app.favorites.root).toContainText('外貌')
})

test.describe('找', () => {
  test('按种类看，再按字找；找不到时说明', async ({ app }) => {
    await app.favorites.kind('grammar').click()
    for (const kind of await app.favorites.items.evaluateAll((list) => list.map((e) => (e as HTMLElement).dataset.kind))) expect(kind).toBe('grammar')
    await app.favorites.kind('all').click()
    await app.favorites.search.fill('うりざね')
    await expect(app.favorites.items).toHaveCount(1)
    await app.favorites.search.fill('这个没有')
    await expect(app.favorites.none).toBeVisible()
  })
})

test('点详情，看到它的解释，再到书里的那一句', async ({ app }) => {
  await app.favorites.details('瓜実顔').click()
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  await app.lookup.toBook()
  await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0003')
})

test('匹配数、全选范围、示例总数独立，详情保留收藏导航', async ({ app }) => {
  const f = app.favorites
  await f.search.fill('瓜実顔')
  await expect(f.items).toHaveCount(3)
  await expect(f.items.first()).toHaveAttribute('data-id', '瓜実顔')
  await expect(f.scope).toContainText(/3.*25/)
  await expect(f.clearSamples).toContainText('25')
  await f.details('瓜実顔').click()
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  await expect(app.nav.favorites).toHaveAttribute('aria-current', 'page')
  if (await app.lookup.root.isVisible()) await app.lookup.back.click()
  await expect(f.search).toHaveValue('瓜実顔')
  await f.menu('Select')
  await f.pick.all.click()
  await expect(f.pick.count).toContainText('3')
  await expect(f.add).toHaveCount(0)
  await f.pick.exit.click()
  await f.search.fill('空白测试不存在')
  await expect(f.none).toBeVisible()
  await expect(app.lookup.result).toHaveCount(0)
  await f.reset.click()
  await expect(f.items).toHaveCount(25)
})
test('窄栏没有读音时原句仍在词义下方，列表末尾的清空按钮可点', async ({ app, page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const f = app.favorites
  const item = f.item('peep into')
  await item.scrollIntoViewIfNeeded()
  await expect
    .poll(() =>
      item.evaluate((row) => {
        const word = row.querySelector('.word')?.getBoundingClientRect()
        const meaning = row.querySelector('.meaning')?.getBoundingClientRect()
        const line = row.querySelector('.line')?.getBoundingClientRect()
        return !!word && !!meaning && !!line && word.bottom <= meaning.top && meaning.bottom <= line.top
      }),
    )
    .toBe(true)
  await f.clearSamples.evaluate((button) => button.scrollIntoView({ block: 'end' }))
  await expect
    .poll(() =>
      f.clearSamples.evaluate((button) => {
        const box = button.getBoundingClientRect()
        return [box.top + 2, box.bottom - 2].every((y) => button.contains(document.elementFromPoint(box.left + box.width / 2, y)))
      }),
    )
    .toBe(true)
})

test('只看我的可以恢复，清空示例保留新收藏和笔记', async ({ app }) => {
  const f = app.favorites
  await f.mine.click()
  await expect(f.none).toBeVisible()
  await f.add.click()
  await f.edit.text.fill('蜻蛉')
  await f.edit.extras.click()
  await f.edit.note.fill('来自今天的阅读')
  await f.edit.save.click()
  await expect(f.items).toHaveCount(1)
  await f.mine.click()
  await expect(f.items).toHaveCount(26)
  await f.clearSamples.click()
  await expect(f.items).toHaveCount(1)
  await expect(f.items.first()).toContainText('来自今天的阅读')
  await app.undo.click()
  await expect(f.items).toHaveCount(26)
})

test('清空示例以后是空的画面，撤销就回来', async ({ app }) => {
  await app.favorites.clearSamples.click()
  await expect(app.favorites.empty).toBeVisible()
  await expect(app.toast).toContainText(text('favorites', 'samplesCleared'))
  await app.undo.click()
  await expect(app.favorites.item('瓜実顔')).toBeVisible()
})

test('没有筛选时不写范围；看完详情回来，列表在原来的位置，焦点回到那一条', async ({ app, page }) => {
  const f = app.favorites
  await expect(f.scope).toHaveCount(0)
  const name = (await f.items.nth(20).getAttribute('data-id')) ?? ''
  await f.item(name).evaluate((row) => row.scrollIntoView({ block: 'center' }))
  const top = async () => (await f.item(name).boundingBox())?.y ?? Number.NaN
  const before = await top()
  await f.details(name).click()
  await expect(app.lookup.result).toHaveAttribute('data-id', name)
  // 宽屏的旁栏只有关闭，手机上只有返回
  expect((await app.lookup.close.count()) + (await app.lookup.back.count())).toBe(1)
  // 旁栏打开时列表变窄，点的那一条留在原来的高度
  if (await f.root.isVisible()) expect(Math.abs((await top()) - before)).toBeLessThan(3)
  await app.lookup.leave()
  await expect(f.item(name)).toBeInViewport({ ratio: 1 })
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
  await expect(f.details(name)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(app.lookup.result).toHaveAttribute('data-id', name)
})

test('例句前面的按钮念例句，单词后面的念单词', async ({ app }) => {
  const f = app.favorites
  const play = f.row('瓜実顔').getByTestId(ids.favorites.itemPlay)
  await play.click()
  await expect.poll(async () => (await app.heard()).length).toBeGreaterThan(0)
  const [button, line] = await Promise.all([play.boundingBox(), f.row('瓜実顔').locator('.line').boundingBox()])
  expect(button && line && button.x < line.x && Math.abs(button.y + button.height / 2 - (line.y + line.height / 2)) < 12).toBe(true)
})

test('在句子的详情里又点进一个词：返回退一步，回到收藏一下子到列表', async ({ app }) => {
  const f = app.favorites
  await f.kind('sentence').click()
  const name = (await f.items.first().getAttribute('data-id')) ?? ''
  await f.details(name).click()
  await expect(app.lookup.result).toHaveAttribute('data-id', name)
  const deeper = async () => {
    if (!(await app.lookup.partOpen.isVisible())) await app.lookup.part(0).click()
    await app.lookup.partOpen.click()
    await expect(app.lookup.result).not.toHaveAttribute('data-id', name)
  }
  await deeper()
  await app.lookup.back.click()
  await expect(app.lookup.result).toHaveAttribute('data-id', name)
  await deeper()
  await app.lookup.close.click()
  await expect(app.lookup.result).toHaveCount(0)
  await expect(f.item(name)).toBeInViewport()
  await expect(f.details(name)).toBeFocused()
})
