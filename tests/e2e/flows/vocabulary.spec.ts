import type { Locator } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { GOOD } from '../../fakes/services.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

/** 「女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。」 */
const LINE = 'c001-0003'
async function open(app: App) {
  const reader = await app.openBook('yume')
  await reader.openQuietly(LINE)
  return reader
}
type Box = { x: number; y: number; width: number; height: number }
const boxes = (all: Locator) => all.evaluateAll((list) => list.map((e) => e.getBoundingClientRect()).map(({ x, y, width, height }): Box => ({ x, y, width, height })))
const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5
const everyCell = (app: App) => app.reader.analysis.locator('[data-vocabulary] li')
const heard = async (app: App) => (await app.heard()).filter((h) => h.startsWith('朗读') || h.startsWith('AI'))

test('选中一个词：原句里标出来，格子里出现查询和收藏；哪一格都不动，也不多问 AI', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await open(app)
  await expect(reader.picked).toHaveCount(0)
  const before = await boxes(everyCell(app))
  const scroll = () => reader.study.evaluate((e) => e.scrollHeight)
  const height = await scroll()
  expect(before.length).toBeGreaterThan(8)
  // 手指点的要 44，鼠标点的可以小一些
  const key = (await app.page.evaluate(() => matchMedia('(pointer: coarse)').matches)) ? { width: 43.9, height: 43.9 } : { width: 32.9, height: 37.9 }

  for (const [text, n] of [
    ['敷いて', 7],
    ['瓜実顔', 11],
  ] as const) {
    await reader.pickWord(text)
    await expect(reader.picked).toHaveCount(1)
    const cell = reader.cell(text)
    await expect(cell.getByTestId(ids.reader.wordPick)).toHaveAttribute('aria-pressed', 'true')
    await expect(reader.word(LINE, n)).toHaveAttribute('data-on', 'true')
    // 两个按钮都在这一格里，按得准，不和喇叭叠在一起
    const [look, save, sound] = await boxes(cell.locator(`[data-testid="${ids.reader.wordLink}"], [data-testid="${ids.reader.save}"], [data-testid="${ids.reader.speakWord}"]`)).then((b) => b.sort((a, c) => c.y - a.y || a.x - c.x))
    const [whole] = await boxes(cell)
    for (const b of [look, save, sound]) {
      expect(inside(b as Box, whole as Box)).toBe(true)
      expect((b as Box).width).toBeGreaterThanOrEqual(key.width)
      expect((b as Box).height).toBeGreaterThanOrEqual(key.height)
    }
    expect([apart(look as Box, save as Box), apart(look as Box, sound as Box), apart(save as Box, sound as Box)]).toEqual([true, true, true])
    // 没有再展开一层，也没有催人接 AI
    await expect(reader.analysis.getByTestId(ids.lookup.sense)).toHaveCount(0)
    await expect(reader.explain.settings).toHaveCount(0)
    expect(await scroll()).toBe(height)
  }
  // 滚动过的话整体会移，彼此之间不能变
  const after = await boxes(everyCell(app))
  const move = (after[0] as Box).y - (before[0] as Box).y
  expect(after.map((b, i) => [b.x - (before[i] as Box).x, b.y - (before[i] as Box).y - move, b.width - (before[i] as Box).width, b.height - (before[i] as Box).height].every((d) => Math.abs(d) < 0.5))).toEqual(after.map(() => true))
  expect(services.chats).toEqual([])
  expect(services.said).toEqual([])
})

test('没有接 AI 时选词，也不出现“去设置”和更多例句', async ({ app }) => {
  const reader = await open(app)
  await reader.pickWord('長い')
  await expect(reader.wordLink('長い')).toBeVisible()
  await expect(reader.explain.settings).toHaveCount(0)
  await expect(reader.explain.trouble('key')).toHaveCount(0)
})

test('书签在格子里存、在格子里取消；放开以后，收藏过的还看得出', async ({ app }) => {
  const reader = await open(app)
  await reader.pickWord('長い')
  const cell = reader.cell('長い')
  const save = cell.getByTestId(ids.reader.save)
  await expect(save).toHaveAttribute('aria-pressed', 'false')
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await expect(reader.word(LINE, 2)).toHaveAttribute('data-saved', 'true')
  await expect(reader.word(LINE, 2)).toHaveCSS('text-decoration-thickness', '1.5px')
  await reader.tapCell(cell)
  await expect(save).toHaveCount(0)
  await expect(cell.locator('.kept')).toBeVisible()
  await reader.pickWord('長い')
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'false')
  await reader.tapCell(cell)
  await expect(cell.locator('.kept')).toHaveCount(0)
})

test('点问号才去查；回来时选中的词、滚到的位置和焦点都还在', async ({ app }) => {
  const reader = await open(app)
  await reader.cell('横たえている').scrollIntoViewIfNeeded()
  await reader.pickWord('横たえている')
  const top = await reader.scrolled()
  await reader.wordLink('横たえる').click()
  await expect(app.lookup.result).toHaveAttribute('data-id', '横たえる')
  await app.lookup.close.click()
  await expect(app.lookup.sheet).toBeHidden()
  await expect(reader.analysis).toHaveAttribute('data-id', LINE)
  await expect(reader.picked).toHaveAttribute('data-id', '横たえている')
  await expect(reader.word(LINE, 15)).toHaveAttribute('data-on', 'true')
  await expect(reader.wordLink('横たえる')).toBeFocused()
  expect(await reader.scrolled()).toBe(top)
})

test('只用键盘也能选词、查询、收藏', async ({ app, page }) => {
  const reader = await open(app)
  await reader.cell('髪').getByTestId(ids.reader.wordPick).focus()
  await page.keyboard.press('Enter')
  await expect(reader.picked).toHaveAttribute('data-id', '髪')
  // 按一下 Tab 是喇叭，再按是查询、收藏
  const order: string[] = []
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab')
    order.push((await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) ?? '')
  }
  expect(order).toEqual([ids.reader.speakWord, ids.reader.wordLink, ids.reader.save])
  await page.keyboard.press('Enter')
  await expect(reader.cell('髪').getByTestId(ids.reader.save)).toHaveAttribute('aria-pressed', 'true')
})

test('转屏幕换成另一种排法：选中的词、键盘焦点都还在那一格', async ({ app, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const reader = await open(app)
  await reader.pickWord('横たえている')
  const link = reader.wordLink('横たえる')
  await link.focus()
  for (const [width, height] of [
    [1180, 820],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(reader.picked).toHaveAttribute('data-id', '横たえている')
    await expect(link).toBeFocused()
    await expect(link).toBeInViewport({ ratio: 1 })
  }
})

test('点喇叭只念那个词，不选中；真的出声时换成五条短线，念完换回来', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  services.pace = 0.5
  const reader = await open(app)
  await reader.pickWord('長い')
  const speaker = reader.speakWord('輪郭')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)
  await speaker.click()
  await app.speech.ai.click()
  await expect(speaker.locator('[data-sounding] rect')).toHaveCount(5)
  // 选中的还是刚才那个词
  await expect(reader.picked).toHaveAttribute('data-id', '長い')
  await expect(app.lookup.sheet).toBeHidden()
  expect(await heard(app)).toEqual(['AI 0.0'])
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)
})

test('还在生成时只是转圈，不算出声；再点一下就不念了', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await open(app)
  services.thinking = 1500
  const speaker = reader.speakWord('輪郭')
  await speaker.click()
  await app.speech.ai.click()
  await expect(speaker).toHaveAttribute('data-state', 'making')
  await expect(speaker).toHaveAttribute('aria-busy', 'true')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)
  await speaker.click()
  await expect(speaker).not.toHaveAttribute('data-state')
  // 做好了也不会自己响起来
  await expect.poll(() => services.said.length).toBe(1)
  await app.page.waitForTimeout(1700)
  expect(await heard(app)).toEqual([])

  services.thinking = 0
  await speaker.click()
  await expect(speaker).toHaveAttribute('data-state', 'sounding')
  // 换一个词念，前一个马上换回喇叭
  await reader.speakWord('髪').click()
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(reader.speakWord('髪')).toHaveAttribute('data-state', 'sounding')
})

test('没念成时喇叭换回来，不会一直动着', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await open(app)
  services.down = true
  const speaker = reader.speakWord('輪郭')
  await speaker.click()
  await app.speech.ai.click()
  await expect(app.toast).toContainText(text('player', 'speech.why.offline'))
  expect(await heard(app)).toEqual([])
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(speaker).not.toHaveAttribute('aria-busy', 'true')
})

test('AI 音频播放失败 时从不亮起五条竖线，真正 start 后才亮起且换词/结束后复原', async ({ app, page, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  services.pace = 0.45
  const reader = await open(app)
  const speaker = reader.speakWord('輪郭')

  // 1. 模拟播放器拒绝启动
  await page.evaluate(() => Object.assign(window, { speechError: 'blocked', speechStartMs: 80 }))
  await speaker.evaluate((el) => {
    let sawSounding = false
    const check = () => {
      if (el.getAttribute('data-state') === 'sounding' || el.querySelector('[data-sounding]')) sawSounding = true
    }
    const obs = new MutationObserver(check)
    obs.observe(el, { attributes: true, childList: true, subtree: true })
    Object.assign(window, {
      __stopWatchSounding: () => {
        obs.disconnect()
        return sawSounding
      },
    })
  })
  await speaker.click()
  await app.speech.ai.click()
  await expect(app.toast).toContainText(text('player', 'error.blocked'))
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __stopWatchSounding(): boolean }).__stopWatchSounding())).toBe(false)

  // 2. 延迟真正 onstart：开始前不显示五条竖线，start 后显示 5 条，end 后恢复喇叭
  await page.evaluate(() => Object.assign(window, { speechError: null, speechStartMs: 280 }))
  await speaker.click()
  await expect(speaker).not.toHaveAttribute('data-state', 'sounding')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)
  await expect(speaker).toHaveAttribute('data-state', 'sounding')
  await expect(speaker.locator('[data-sounding] rect')).toHaveCount(5)
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(speaker.locator('[data-sounding]')).toHaveCount(0)

  // 3. 尚未 start 时改点另一个词：前一个词绝不亮起，只响应后一个词
  const other = reader.speakWord('髪')
  await page.evaluate(() => Object.assign(window, { speechStartMs: 250 }))
  await speaker.click()
  await other.click()
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(other).toHaveAttribute('data-state', 'sounding')
  await expect(speaker).not.toHaveAttribute('data-state')
  await expect(other).not.toHaveAttribute('data-state')
})

test('助词也在自己的格子里选中，不换地方', async ({ app }) => {
  const reader = await open(app)
  const cell = reader.analysis.getByTestId(ids.reader.particle).filter({ hasText: 'は' }).first()
  await cell.scrollIntoViewIfNeeded()
  const count = await everyCell(app).count()
  await reader.tapCell(cell)
  await expect(cell).toHaveAttribute('data-on', 'true')
  await expect(everyCell(app)).toHaveCount(count)
  await expect(reader.word(LINE, 1)).toHaveAttribute('data-on', 'true')
  await expect(cell.getByTestId(ids.reader.wordLink)).toBeVisible()
  await expect(cell.getByTestId(ids.reader.save)).toBeVisible()
})

test('词组选中以后，原句里的几个词一起标出来，能收藏', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.paste.click()
  await app.importing.text.fill('母が腹を立てる。')
  await app.importing.language('ja').click()
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await reader.openQuietly('c001-0001')
  await expect(reader.translation).toContainText('的译文。')
  const phrase = reader.analysis.getByTestId(ids.explain.phrase)
  await expect(phrase).toHaveAttribute('data-id', '腹を立てる')
  const asked = services.chats.length
  await reader.tapCell(phrase)
  await expect(reader.picked).toHaveCount(1)
  await expect(reader.sentence('c001-0001').locator('[data-word][data-on]')).toHaveText([/腹/, 'を', /立.*てる/])
  await phrase.getByTestId(ids.reader.save).click()
  await expect(phrase.getByTestId(ids.reader.save)).toHaveAttribute('aria-pressed', 'true')
  expect(services.chats).toHaveLength(asked)
})

test.describe('右边一栏', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 960, '手机上是上下分开')
  test('最上面的按钮在任何宽度都只有一行；以前存的特别窄的比例也能用，双击还原', async ({ app }) => {
    const reader = await open(app)
    const line = async () => {
      const list = await boxes(reader.analysis.locator('[role=toolbar] button:visible'))
      const [panel] = await boxes(reader.analysis)
      expect(new Set(list.map((b) => Math.round(b.y + b.height / 2))).size).toBe(1)
      expect(list.every((b) => inside(b, panel as Box))).toBe(true)
      for (let i = 1; i < list.length; i++) expect(apart(list[i - 1] as Box, list[i] as Box)).toBe(true)
    }
    await line()
    const grip = reader.grip
    await grip.focus()
    for (let i = 0; i < 12; i++) await grip.press('ArrowRight')
    const [narrow] = await boxes(reader.analysis)
    expect((narrow as Box).width).toBeLessThan(350)
    await line()
    await expect(reader.listenOnce).toBeVisible()
    await expect(reader.nextSentence).toBeVisible()
    // 收进“更多”里的还在
    await reader.menu('ListenOn')
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await grip.dblclick()
    await expect.poll(async () => ((await boxes(reader.analysis))[0] as Box).width).toBeGreaterThan(420)
    // 解释拉到最宽，正文上面那一行也不挤在一起，翻页还在
    await grip.press('End')
    await expect(reader.nextPage).toBeVisible()
    const head = await boxes(reader.root.locator('header button:visible'))
    expect(head.length).toBeGreaterThan(4)
    for (let i = 1; i < head.length; i++) expect(apart(head[i - 1] as Box, head[i] as Box)).toBe(true)
  })
})
