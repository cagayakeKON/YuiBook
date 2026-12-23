import { expect, test, text } from '../test.ts'

test.beforeEach(({ app }) => app.start('/favorites'))

test.describe('自己加', () => {
  test('什么都没填时说明，填好就排在最前面，关掉再打开还在', async ({ app }) => {
    await app.favorites.add.click()
    await app.favorites.edit.save.click()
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
  test('一起加上一个新的标签', async ({ app }) => {
    const name = (await app.favorites.items.first().getAttribute('data-id')) ?? ''
    await app.favorites.menu('Select')
    await app.favorites.item(name).click()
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

test('点一条，看到它的解释，再到书里的那一句', async ({ app }) => {
  await app.favorites.item('瓜実顔').click()
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  await app.lookup.toBook.click()
  await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0003')
})

test('清空示例以后是空的画面，撤销就回来', async ({ app }) => {
  await app.favorites.clearSamples.click()
  await expect(app.favorites.empty).toBeVisible()
  await expect(app.toast).toContainText(text('favorites', 'samplesCleared'))
  await app.undo.click()
  await expect(app.favorites.item('瓜実顔')).toBeVisible()
})
