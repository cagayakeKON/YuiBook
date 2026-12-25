import type { Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { GOOD } from '../../fakes/services.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

test.beforeEach(({ app }) => app.start('/favorites'))

/** 每一条里的勾，都没有压在字上 */
const clearOfText = (app: App) =>
  app.favorites.items.evaluateAll((list) =>
    list.flatMap((row) => {
      const check = row.querySelector('.check')?.getBoundingClientRect()
      if (!check) return [`${(row as HTMLElement).dataset.id} 没有勾`]
      const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      const hit: string[] = []
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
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
  test('语法能写用法；存好接着加一条，种类不变；详情里都看得到，不请求 AI', async ({ app, services }) => {
    const { edit } = app.favorites
    await app.favorites.add.click()
    await edit.kind('grammar').click()
    await edit.text.fill('〜ざるを得ない')
    await edit.meaning.fill('不得不')
    await edit.usage.fill('接在动词未然形后面，带有不情愿的语气。')
    await edit.example.fill('行かざるを得ない。')
    await edit.again.click()
    // 马上是一张空的，种类接着用
    await expect(edit.dialog).toBeVisible()
    await expect(edit.text).toHaveValue('')
    await expect(edit.kind('grammar')).toHaveAttribute('aria-pressed', 'true')
    await edit.text.fill('〜にすぎない')
    await edit.save.click()
    await expect(edit.dialog).toHaveCount(0)

    await expect(app.favorites.items.first()).toHaveAttribute('data-id', '〜にすぎない')
    const entry = app.favorites.item('〜ざるを得ない')
    for (const words of ['不得不', '接在动词未然形后面', '行かざるを得ない。']) await expect(entry).toContainText(words)
    await app.favorites.details('〜ざるを得ない').click()
    await expect(app.lookup.result).toHaveAttribute('data-id', '〜ざるを得ない')
    await expect(app.lookup.result).toContainText('带有不情愿的语气')
    await expect(app.lookup.result).toContainText('行かざるを得ない。')
    expect(services.chats).toHaveLength(0)
  })
  test('没写的地方说清楚，详情照样打得开；很长的字不撑破一条', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const f = app.favorites
    await f.show({ columns: 2 })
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
      expect(await item.evaluate((row) => row.scrollWidth - row.clientWidth)).toBeLessThanOrEqual(0)
    }
    await f.details('Donaudampfschifffahrtselektrizitätenhauptbetriebswerk').click()
    await expect(app.lookup.result).toBeVisible()
    expect(await app.lookup.result.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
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
  test('换了筛选以后，前面选的还在，写明有几条没显示；一起删、一起撤销', async ({ app }) => {
    const f = app.favorites
    const count = await f.items.count()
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
    await expect(f.items).toHaveCount(count - 2)
    await expect(f.item('瓜実顔')).toHaveCount(0)
    await app.undo.click()
    await expect(f.items).toHaveCount(count)
  })
  test('一起加上一个新的标签', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const name = (await app.favorites.items.first().getAttribute('data-id')) ?? ''
    await app.favorites.menu('Select')
    await app.favorites.item(name).click()
    // 窄屏上勾选框也不能压到字上
    expect(await clearOfText(app)).toEqual([])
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
  await expect(app.favorites.items.locator('.tail i', { hasText: '动作' })).toHaveCount(5)
  await app.favorites.menu('Tags')
  await app.favorites.tags.names.first().fill('长相')
  await app.favorites.tags.remove('动作').click()
  await app.favorites.tags.save.click()
  await expect(app.favorites.root).toContainText('长相')
  // 语法的说明里也有“动作”两个字，这里只看标签
  await expect(app.favorites.items.locator('.tail i', { hasText: '动作' })).toHaveCount(0)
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

test.describe('筛选和先后', () => {
  test('书和标签一起用，下面写着现在筛的是什么；一个个去掉，或者一次清掉', async ({ app }) => {
    const f = app.favorites
    await f.narrow('夢十夜', '动作')
    await expect(f.filter.chips).toHaveCount(2)
    await expect(f.items).toHaveCount(4)
    await expect(f.scope).toContainText(/4.*25/)
    await f.filter.chip('夢十夜').click()
    await expect(f.filter.chips).toHaveCount(1)
    await expect(f.items).toHaveCount(5)
    // 同一样再点一下就去掉
    await f.narrow('动作')
    await expect(f.filter.chips).toHaveCount(0)
    await expect(f.items).toHaveCount(25)
    await f.narrow('夢十夜', '外貌')
    await expect(f.items).toHaveCount(4)
    await f.reset.click()
    await expect(f.items).toHaveCount(25)
    await expect(f.scope).toHaveCount(0)
  })
  test('按着筛选看，看完详情回来，筛的还在；筛到一条都没有时能清掉', async ({ app }) => {
    const f = app.favorites
    await f.narrow('夢十夜', '动作')
    const name = (await f.items.nth(1).getAttribute('data-id')) ?? ''
    await f.details(name).click()
    await expect(app.lookup.result).toHaveAttribute('data-id', name)
    await app.lookup.leave()
    await expect(f.items).toHaveCount(4)
    await expect(f.details(name)).toBeFocused()
    await f.kind('grammar').click()
    await expect(f.none).toBeVisible()
    await f.none.getByTestId(ids.favorites.reset).click()
    await expect(f.items).toHaveCount(25)
  })
  test('按书里的顺序排：每本书都是单词、句子、语法；关掉再打开还是这样，换回来新加的又在最前面', async ({ app }) => {
    const f = app.favorites
    for (const [kind, words] of [
      ['word', '蜻蛉'],
      ['grammar', '〜にすぎない'],
    ] as const) {
      await f.add.click()
      await f.edit.kind(kind).click()
      await f.edit.text.fill(words)
      await f.edit.save.click()
      await expect(f.items.first()).toHaveAttribute('data-id', words)
    }
    await f.show({ order: 'book' })
    const kinds = () => f.items.evaluateAll((list) => list.map((e) => (e as HTMLElement).dataset.kind))
    await expect.poll(async () => (await kinds())[0]).toBe('word')
    await app.reopen()
    await f.items.first().waitFor()
    expect((await kinds())[0]).toBe('word')
    await f.display.button.click()
    await expect(f.display.order('book')).toHaveAttribute('aria-pressed', 'true')
    await f.display.order('recent').click()
    await app.page.keyboard.press('Escape')
    await expect(f.items.first()).toHaveAttribute('data-id', '〜にすぎない')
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
  await page.setViewportSize({ width: 360, height: 800 })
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
  // 一段里的第一条，最上面藏着 1 像素的分隔线
  await expect(f.item(name)).toBeInViewport({ ratio: 0.99 })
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
  // 原句可能有两行，三角对着第一行
  expect(button && line && button.x < line.x && Math.abs(button.y + button.height / 2 - (line.y + 12)) < 4).toBe(true)
  await f.speak('瓜実顔').click()
  await expect.poll(async () => (await app.heard()).at(-1)).toBe('朗读 瓜実顔')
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

test.describe('栏数', () => {
  // iPad 也算触屏，按宽度分
  const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 600
  const top = async (app: App, name: string) => (await app.favorites.item(name).boundingBox())?.y ?? Number.NaN
  const middle = (app: App, name: string) => app.favorites.item(name).evaluate((row) => row.scrollIntoView({ block: 'center' }))

  test('手机一到两栏，iPad 和电脑一到三栏；和密度各管各的，关掉再打开还在', async ({ app, page }) => {
    const f = app.favorites
    const most = phone(page) ? 2 : 3
    await f.display.button.click()
    await expect(f.display.columns).toHaveCount(most)
    await expect(f.display.column(1)).toHaveAttribute('aria-pressed', 'true')
    await f.display.column(most).click()
    await expect(f.display.panel).toBeVisible()
    expect(await f.widths()).toHaveLength(most)
    await f.display.density('compact').click()
    await expect(f.compact.first()).toBeVisible()
    expect(await f.widths()).toHaveLength(most)
    await expect(f.display.column(most)).toHaveAttribute('aria-pressed', 'true')
    // 按返回只收起这一块，不离开收藏
    await app.page.goBack()
    await expect(f.display.panel).toBeHidden()
    await expect(f.root).toBeVisible()
    await f.kind('word').click()
    expect(await f.widths()).toHaveLength(most)
    await app.reopen()
    await f.items.first().waitFor()
    expect(await f.widths()).toHaveLength(most)
    await expect(f.compact.first()).toBeVisible()
  })

  test('360 宽的两栏、820 宽的三栏：字往下写，喇叭在右上角，详情在右下角，按得准，点别处不会打开', async ({ app, page }) => {
    const small = phone(page)
    await page.setViewportSize(small ? { width: 360, height: 800 } : { width: 820, height: 1180 })
    const f = app.favorites
    await f.show({ columns: small ? 2 : 3 })
    const widths = await f.widths()
    expect(widths).toHaveLength(small ? 2 : 3)
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(small ? 160 : 220)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
    const row = f.row('瓜実顔')
    const [card, reading, word, meaning, speak, details, play, line] = await Promise.all(
      [row, row.locator('.reading'), row.locator('.word'), row.locator('.meaning'), f.speak('瓜実顔'), f.details('瓜実顔'), row.getByTestId(ids.favorites.itemPlay), row.locator('.line')].map(async (x) => {
        const b = await x.boundingBox()
        if (!b) throw new Error('没有显示出来')
        return { ...b, right: b.x + b.width, bottom: b.y + b.height }
      }),
    )
    if (!card || !reading || !word || !meaning || !speak || !details || !play || !line) throw new Error('少了一样')
    expect(reading.bottom).toBeLessThanOrEqual(word.y + 1)
    expect(word.bottom).toBeLessThanOrEqual(meaning.y + 1)
    expect(meaning.bottom).toBeLessThanOrEqual(line.y + 1)
    expect([Math.round(speak.width), Math.round(speak.height), Math.round(details.height)]).toEqual([44, 44, 44])
    expect(details.width).toBeGreaterThanOrEqual(44)
    // 喇叭在右上角，“详情”在右下角，都在这一格里面
    expect(speak.x).toBeGreaterThanOrEqual(word.right - 1)
    expect(speak.y).toBeLessThan(word.y + 1)
    expect(details.y).toBeGreaterThan(meaning.bottom)
    for (const b of [speak, details]) {
      expect(b.y).toBeGreaterThanOrEqual(card.y - 1)
      expect(b.right).toBeLessThanOrEqual(card.right + 1)
      expect(b.bottom).toBeLessThanOrEqual(card.bottom + 1)
    }
    // 念原句的在原句前面，和念单词的分开
    expect(play.x).toBeLessThan(line.x)
    expect(play.y).toBeGreaterThanOrEqual(speak.bottom - 1)
    await f.item('瓜実顔').click({ position: { x: 20, y: 40 } })
    await expect(app.lookup.result).toHaveCount(0)
    await f.speak('瓜実顔').click()
    await expect.poll(() => app.heard()).toEqual(['朗读 瓜実顔'])
    await expect(app.lookup.result).toHaveCount(0)
  })

  test('在最上面换栏数、换密度，列表不跳', async ({ app }) => {
    const f = app.favorites
    const name = (await f.items.first().getAttribute('data-id')) ?? ''
    const before = await top(app, name)
    for (const next of [{ columns: 2 }, { density: 'compact' as const }, { columns: 1 }, { density: 'standard' as const }]) {
      await f.show(next)
      expect(await top(app, name)).toBe(before)
    }
  })

  test('旁边开着详情时放不下就少排，关掉回到选的栏数，位置和焦点都还在', async ({ app, page }) => {
    test.skip(phone(page), '手机的详情是整屏的')
    await page.setViewportSize({ width: 1180, height: 820 })
    const f = app.favorites
    await f.show({ columns: 3 })
    const three = await f.widths()
    expect(three).toHaveLength(3)
    const name = (await f.items.nth(10).getAttribute('data-id')) ?? ''
    await middle(app, name)
    const before = await top(app, name)
    await f.details(name).click()
    await expect(f.detail).toBeVisible()
    expect(await f.widths()).toHaveLength(2)
    expect(Math.abs((await top(app, name)) - before)).toBeLessThan(3)
    await f.show({ density: 'compact' })
    await f.display.button.click()
    await expect(f.display.column(3)).toHaveAttribute('aria-pressed', 'true')
    await expect(f.display.panel.getByRole('status')).toContainText('2')
    await page.keyboard.press('Escape')
    await f.show({ density: 'standard' })
    await middle(app, name)
    const now = await top(app, name)
    await app.lookup.close.click()
    await expect(f.detail).toHaveCount(0)
    expect(await f.widths()).toEqual(three)
    await expect.poll(async () => Math.abs((await top(app, name)) - now)).toBeLessThan(3)
    await expect(f.details(name)).toBeFocused()
  })

  test('在旁边的详情里取消收藏：列表留在原来的地方，焦点给旁边的一条', async ({ app, page }) => {
    test.skip(phone(page), '手机的详情是整屏的')
    await page.setViewportSize({ width: 1180, height: 820 })
    const f = app.favorites
    await f.show({ columns: 3 })
    const [name, near] = [(await f.items.nth(10).getAttribute('data-id')) ?? '', (await f.items.nth(9).getAttribute('data-id')) ?? '']
    await middle(app, name)
    await f.details(name).click()
    await expect(app.lookup.result).toHaveAttribute('data-id', name)
    const before = await top(app, near)
    await app.lookup.save.click()
    await expect(f.detail).toHaveCount(0)
    await expect(f.item(name)).toHaveCount(0)
    expect(await f.widths()).toHaveLength(3)
    await expect.poll(async () => Math.abs((await top(app, near)) - before)).toBeLessThan(3)
    await expect(f.details(near)).toBeFocused()
  })

  test('开始选多条时列表一点都不动，勾选框不压住字，退出以后栏数、筛选和位置都还在', async ({ app, page }) => {
    const f = app.favorites
    const most = phone(page) ? 2 : 3
    await f.kind('word').click()
    await f.show({ columns: most })
    const name = (await f.items.nth(9).getAttribute('data-id')) ?? ''
    await f.item(name).evaluate((row) => document.querySelector('main')?.scrollBy(0, row.getBoundingClientRect().top - 180))
    // 眼前的每一条，字都在原来的地方
    const place = () =>
      f.items.evaluateAll((list) =>
        list
          .filter((row) => row.getBoundingClientRect().top > 0 && row.getBoundingClientRect().bottom < innerHeight)
          .flatMap((row) => [row, row.querySelector('.word'), row.querySelector('.meaning'), row.querySelector('.line')].map((x) => x && [(row as HTMLElement).dataset.id, ...['x', 'y', 'width', 'height'].map((k) => Math.round((x.getBoundingClientRect() as unknown as Record<string, number>)[k] ?? 0))].join(' '))),
      )
    const before = await place()
    // 从这一条的菜单开始选，不用滚回最上面
    await f.item(name).click({ button: 'right' })
    await f.menuItem('Select').click()
    await expect(f.pick.bar).toBeVisible()
    await expect(f.item(name)).toHaveAttribute('aria-pressed', 'true')
    expect(await f.widths()).toHaveLength(most)
    await expect.poll(place).toEqual(before)
    expect(await clearOfText(app)).toEqual([])
    const now = await top(app, name)
    // 点贴在上面的按钮时，测试工具会自己先滚一下，所以用 Esc
    await page.keyboard.press('Escape')
    await expect(f.pick.bar).toHaveCount(0)
    expect(await f.widths()).toHaveLength(most)
    await expect(f.kind('word')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Math.abs((await top(app, name)) - now)).toBeLessThan(3)
    await expect(f.details(name)).toBeFocused()
  })
})

test('转过屏幕、窗口跨过旁栏放得下的宽度：接着看同一条，不重新查，回来还在原处', async ({ app, page, services }) => {
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/favorites')
  const f = app.favorites
  await page.setViewportSize({ width: 960, height: 900 })
  const name = '瓜実顔'
  services.thinking = 1200
  const entries = () => services.chats.filter((c) => c.response_format?.json_schema.name === 'entry')
  await f.details(name).click()
  await expect(f.detail).toBeVisible()
  await expect(app.lookup.detail).toBeVisible()
  expect(entries()).toHaveLength(0)
  await app.lookup.detail.click()
  // 还在查的时候就转过去
  for (const [width, height] of [
    [959, 900],
    [960, 900],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height })
    if (width >= 960) await expect(f.detail).toBeVisible()
    else await expect(app.lookup.root).toBeVisible()
    await expect(app.lookup.result).toHaveAttribute('data-id', name)
    await expect(app.nav.favorites).toHaveAttribute('aria-current', 'page')
  }
  await expect(app.lookup.senses.first()).toContainText('瓜実顔的第一种意思')
  expect(entries()).toHaveLength(1)
  await app.lookup.back.click()
  await expect(f.item(name)).toBeInViewport()
  await expect(f.details(name)).toBeFocused()
  await expect(app.lookup.result).toHaveCount(0)
})
test('没开详情时转过屏幕，眼前的那一条还在眼前', async ({ app, page }) => {
  const f = app.favorites
  await page.setViewportSize({ width: 820, height: 1180 })
  await f.show({ columns: 2 })
  const name = (await f.items.nth(16).getAttribute('data-id')) ?? ''
  await f.item(name).evaluate((row) => document.querySelector('main')?.scrollBy(0, row.getBoundingClientRect().top - 200))
  await page.waitForTimeout(300)
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(f.item(name)).toBeInViewport()
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(f.item(name)).toBeInViewport()
})
