import { ids } from '@yuibook/web/src/testids.ts'
import { type FakeServices, GOOD } from '../../fakes/services.ts'
import { sentencesIn } from '../../fakes/writer.ts'
import { file } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

/** 问过的句子，一次一组。不算问人名的 */
const askedIn = (services: FakeServices) => services.chats.map(sentencesIn).filter((s) => s.length)
async function start(app: App, { key = true } = {}) {
  await app.start()
  if (key) await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  return app.reader
}
const LINE = '平塚先生が雪を見た。'

test('仅定位在书内及书架都不产生解释请求，点原文后才查', async ({ app, services }) => {
  const reader = await start(app)
  await reader.openTapSettings()
  await reader.settings.search('locate').click()
  await reader.settings.close.click()
  await reader.openFind()
  await reader.find.input.fill(LINE)
  await reader.find.item('c002-0002').click()
  await expect(reader.sentence('c002-0002')).toHaveAttribute('data-located', 'true')
  await expect(reader.analysis).toBeHidden()
  expect(askedIn(services)).toEqual([])
  await reader.back.click()
  await app.shelf.find(LINE)
  await app.shelf.foundItems.first().click()
  await expect(reader.sentence('c002-0002')).toHaveAttribute('data-located', 'true')
  await expect(reader.analysis).toBeHidden()
  expect(askedIn(services)).toEqual([])
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.translation).toContainText('的译文。')
  expect(askedIn(services)).toEqual([[LINE]])
})

test('点一句：先说正在查，查好了就显示；关掉再打开、断网都还在，不再请求', async ({ app, services }) => {
  const reader = await start(app)
  services.thinking = 900
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.explain.asking).toBeVisible()
  await expect(reader.translation).toContainText('「平塚先生が雪」的译文。')
  await expect(reader.explain.asking).toHaveCount(0)
  expect(askedIn(services)).toEqual([[LINE]])
  services.down = true
  await app.reopen()
  if (!(await reader.analysis.isVisible())) await reader.seeDetails('c002-0002', 0)
  await expect(reader.translation).toContainText('的译文。')
  expect(askedIn(services)).toHaveLength(1)
})

test('朗读且详解在没有缓存的书里一次轻点就解释和朗读，读完仍能看解释', async ({ app, services }) => {
  const reader = await start(app)
  await reader.tapTo('once')
  await reader.turnTo('c002-0002')
  await reader.word('c002-0002', 0).click()
  await expect(reader.actions).toBeHidden()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c002-0002')
  await app.speech.system.click()
  await expect.poll(async () => (await app.heard()).filter((line) => line.startsWith('朗读')).length).toBe(1)
  await expect(reader.root).toHaveAttribute('data-playback', 'paused')
  await expect(reader.translation).toContainText('的译文。')
  expect(askedIn(services)).toHaveLength(1)
})

test('选中多词不自动请求，选一个生词直接补上释义，第二次选用本地结果', async ({ app, services }) => {
  const reader = await start(app)
  const id = 'c002-0002'
  await reader.turnTo(id)
  await reader.select(id, 0, 3)
  await expect(reader.selection.ask).toBeVisible()
  await expect(reader.selection.copy).toBeVisible()
  expect(askedIn(services)).toHaveLength(0)
  await app.page.keyboard.press('Escape')
  await expect(reader.selection.note).toBeHidden()
  for (let i = 0; i < 2; i++) {
    await reader.select(id, 3, 3)
    await expect(reader.selection.words.first()).toContainText('雪的意思')
    await expect(reader.selection.ask).toBeHidden()
    await expect(reader.analysis).toBeHidden()
    expect(askedIn(services)).toHaveLength(1)
    await app.page.keyboard.press('Escape')
    await expect(reader.selection.note).toBeHidden()
  }
})

test('正在查和查好了，点的那句停在原处，不往上也不往下跳', async ({ app, services }) => {
  const reader = await start(app)
  services.thinking = 1500
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.explain.asking).toBeVisible()
  const top = async () => (await reader.word('c002-0002', 0).boundingBox())?.y ?? Number.NaN
  // 展开的动画走完再量
  let before = Number.NaN
  await expect(async () => {
    const last = before
    before = await top()
    expect(before).toBe(last)
  }).toPass({ intervals: [100] })
  await expect(reader.explain.asking).toBeVisible()
  await expect(reader.translation).toContainText('的译文。')
  await expect(reader.explain.asking).toHaveCount(0)
  expect(Math.abs((await top()) - before)).toBeLessThan(1.5)
})

test('从目录打开“提前准备”，目录先收起来；按返回只关这个窗口，再按才离开', async ({ app, page, services }) => {
  const reader = await start(app)
  await reader.showHeader()
  await reader.contents.open.click()
  await reader.contents.prepare('c002').click()
  await expect(app.prepare.start).toBeVisible()
  await expect(reader.contents.panel).toBeHidden()
  // 只是看看多少钱，还没有请求
  expect(askedIn(services)).toEqual([])
  await page.goBack()
  await expect(app.prepare.start).toBeHidden()
  await expect(reader.root).toBeVisible()
  await page.goBack()
  await expect(app.shelf.root).toBeVisible()
})

test('还没有接上 AI：说明原因，能去设置；接上以后自己去查', async ({ app, services }) => {
  const reader = await start(app, { key: false })
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.explain.trouble('key')).toBeVisible()
  await reader.explain.settings.click()
  await app.settings.key('openrouter').enter.click()
  await app.settings.typeKey.fill(GOOD.openrouter)
  await app.settings.connect.click()
  await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')
  if (await app.settings.back.isVisible()) await app.settings.back.click()
  await app.settings.close.click()
  await expect(reader.translation).toContainText('的译文。')
  expect(askedIn(services)).toHaveLength(1)
})

test('额度用完、不肯回答：各有各的说法，好了以后能再查', async ({ app, services }) => {
  const reader = await start(app)
  services.refuses = '雪'
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.explain.trouble('refused')).toBeVisible()
  services.refuses = ''
  await reader.explain.retry.click()
  await expect(reader.translation).toContainText('的译文。')
})

test('重新解释能撤销；自己写的译文不会被盖掉', async ({ app, services }) => {
  const reader = await start(app)
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.translation).toContainText('的译文。')
  await reader.menu('Edit')
  await reader.edit.translation.fill('我写的译文')
  await reader.edit.save.click()
  await expect(reader.translation).toContainText('我写的译文')
  await reader.menu('Explain')
  await expect(app.toast).toContainText(text('explain', 'redone'))
  await expect(reader.translation).toContainText('我写的译文')
  expect(askedIn(services)).toHaveLength(2)
  await app.undo.click()
  await expect(reader.translation).toContainText('我写的译文')
})

test('准备一章：说清楚多少句、多少钱；做完以后点哪句都不再请求，有一句不肯回答也不耽误别的', async ({ app, services }) => {
  test.slow()
  const reader = await start(app)
  services.refuses = '平塚'
  await reader.showHeader()
  await reader.contents.open.click()
  await expect(reader.contents.prepare('c002')).toHaveAttribute('data-state', 'none')
  await reader.contents.prepare('c002').click()
  await expect(app.prepare.chapter('c002')).toHaveAttribute('data-state', 'on')
  await expect(app.prepare.chapter('c003')).toHaveAttribute('data-state', 'free')
  await expect(app.prepare.sum).toContainText('美元')
  const left = Number(await app.prepare.sum.getAttribute('data-id'))
  await app.prepare.speed('fast').click()
  await app.prepare.start.click()
  if (!(await reader.contents.panel.isVisible())) await reader.contents.open.click()
  await expect(reader.contents.prepare('c002')).toHaveAttribute('data-state', 'all', { timeout: 30_000 })
  const asked = askedIn(services)
  // 每一句都问过，除了要找出是哪一句的那几批，没有重复的
  expect(new Set(asked.flat()).size).toBeGreaterThan(1)
  expect(services.chats.every((c) => c.service_tier !== 'flex')).toBe(true)
  expect(left).toBeGreaterThan(20)
  services.down = true
  await reader.contents.item('c002').click()
  await reader.turnTo('c002-0003')
  await reader.seeDetails('c002-0003', 0)
  await expect(reader.translation).toContainText('的译文。')
  expect(askedIn(services)).toHaveLength(asked.length)
})

test('从书架准备几章：选过的快慢记得住，任务一章一个', async ({ app, services }) => {
  test.slow()
  const reader = await start(app)
  const id = await reader.root.getAttribute('data-id')
  if (!id) throw new Error('导入后缺少书号')
  await app.start()
  await expect(app.shelf.book(id)).toBeVisible()
  await expect(app.jobs.entry).toHaveCount(0)
  await app.shelf.menu(id, 'Prepare')
  await expect(app.prepare.chapter('c004').getByRole('checkbox')).toBeEnabled()
  await app.prepare.quick('all').click()
  await app.prepare.speed('fast').click()
  services.thinking = 1500
  await app.prepare.start.click()
  await app.jobs.entry.click()
  await expect(app.jobs.rows).toHaveCount(3)
  await expect(app.jobs.row('done')).toHaveCount(3, { timeout: 40_000 })
  await app.jobs.close.click()
  await app.shelf.menu(id, 'Prepare')
  await expect(app.prepare.speed('fast').getByRole('radio')).toBeChecked()
  await expect(app.prepare.chapter('c002')).toHaveAttribute('data-state', 'off')
  await expect(app.prepare.sum).toHaveAttribute('data-id', '0')
  await app.prepare.cancel.click()
  await app.shelf.menu(id, 'Remove')
  await expect(app.removing.dialog).toBeVisible()
  await app.removing.cancel.click()
})

test('单词：这一句里的意思先有，词条只问一次；收藏里翻看不请求', async ({ app, services }) => {
  const reader = await start(app)
  await reader.seeDetails('c002-0002', 0)
  await expect(reader.translation).toContainText('的译文。')
  // 选中这个词，再点格子里的问号才去查。
  await reader.pickWord('雪')
  await reader.wordLink('雪').click()
  await expect(app.lookup.meaning).toContainText('雪的意思')
  await expect(app.lookup.senses.filter({ hasText: '雪的第一种意思' })).toBeVisible()
  await app.lookup.save.click()
  const cards = () => services.chats.filter((c) => c.response_format?.json_schema.name === 'entry').length
  expect(cards()).toBe(1)
  await app.start('/favorites')
  await app.favorites.details('雪').click()
  await expect(app.lookup.senses.first()).toBeVisible()
  await app.start('/lookup')
  await app.lookup.history('雪').click()
  await expect(app.lookup.senses.filter({ hasText: '雪的第一种意思' })).toBeVisible()
  expect(cards()).toBe(1)
})

test('收藏页一条条翻过去，一次请求都不发', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/favorites')
  await expect(app.favorites.items.first()).toBeVisible()
  await expect(app.lookup.result).toHaveCount(0)
  for (let n = 0; n < 8; n++) {
    await app.favorites.items.nth(n).click()
    await expect(app.lookup.result).toHaveCount(0)
  }
  // 主动点开详情，看的也只是存着的
  for (const kind of ['word', 'sentence', 'grammar'] as const) {
    await app.favorites.kind(kind).click()
    const name = (await app.favorites.items.first().getAttribute('data-id')) ?? ''
    await app.favorites.details(name).click()
    await expect(app.lookup.result).toHaveAttribute('data-id', name)
    await app.page.waitForTimeout(400)
    await app.lookup.leave()
    await expect(app.lookup.result).toHaveCount(0)
  }
  expect(services.chats).toHaveLength(0)
})

test('看详情不自己去查，点了才查一次；关掉回到筛选结果，再看不重复查询', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/favorites')
  const f = app.favorites
  await f.search.fill('瓜実顔')
  await f.show({ density: 'compact' })
  await expect(f.item('瓜実顔').locator('.line')).toBeHidden()
  await expect(app.lookup.result).toHaveCount(0)
  for (let i = 0; i < 2; i++) {
    await f.details('瓜実顔').click()
    await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
    if (i === 0) {
      await expect(app.lookup.detail).toBeVisible()
      await app.page.waitForTimeout(400)
      expect(services.chats).toHaveLength(0)
      await app.lookup.detail.click()
    }
    await expect(app.lookup.senses.first()).toContainText('瓜実顔的第一种意思')
    await expect(app.lookup.senses.first()).toContainText('これは瓜実顔の例です。')
    await expect(app.lookup.senses.first()).toContainText('这是例句的译文。')
    await app.lookup.leave()
    await expect(app.lookup.result).toHaveCount(0)
    await expect(f.search).toHaveValue('瓜実顔')
    expect(services.chats.filter((c) => c.response_format?.json_schema.name === 'entry')).toHaveLength(1)
  }
})

test('没有连接 AI 时，收藏的详情不催人连接，也没有查询的按钮', async ({ app }) => {
  await app.start('/favorites')
  await app.favorites.details('瓜実顔').click()
  await expect(app.lookup.result).toHaveAttribute('data-id', '瓜実顔')
  await expect(app.lookup.meaning).toBeVisible()
  await app.page.waitForTimeout(400)
  for (const gone of [app.lookup.detail, app.lookup.question, app.page.getByTestId(ids.lookup.askOpen), app.page.getByTestId(ids.explain.trouble)]) await expect(gone).toHaveCount(0)

  // 从句子的详情再点进一个词，也一样
  await app.start('/favorites')
  await app.favorites.kind('sentence').click()
  await app.favorites.details((await app.favorites.items.first().getAttribute('data-id')) ?? '').click()
  await app.lookup.part(0).click()
  await app.lookup.partOpen.click()
  await expect(app.lookup.result).toHaveAttribute('data-kind', 'word')
  await expect(app.lookup.meaning).toBeVisible()
  await app.page.waitForTimeout(400)
  await expect(app.page.getByTestId(ids.explain.trouble)).toHaveCount(0)
})

test('查询：打字、图片都能问，问过的不再请求；接着问的留着', async ({ app, page, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/lookup')
  await app.lookup.ask('夕立')
  await expect(app.lookup.meaning).toContainText('夕立的意思')
  await expect(app.lookup.senses).toHaveCount(1)
  await app.lookup.question.fill('平时说话会用吗')
  await app.lookup.askMore.click()
  await expect(app.lookup.answers.first()).toHaveAttribute('data-state', 'done')
  await expect(app.lookup.answers.first()).toContainText('平时说话也会用')
  expect(services.chats).toHaveLength(2)

  await app.reopen()
  await app.lookup.ask('夕立')
  await expect(app.lookup.answers.first()).toContainText('平时说话也会用')
  expect(services.chats).toHaveLength(2)
  await app.lookup.answerRemove.first().click()
  await expect(app.lookup.answers).toHaveCount(0)
  await app.undo.click()
  await expect(app.lookup.answers).toHaveCount(1)
  await app.lookup.back.click()

  const picture = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 200, height: 300 }).toDataURL('image/png').split(',')[1] ?? '')
  await app.lookup.imageFile.setInputFiles({ name: 'ok.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') })
  await expect(app.lookup.meaning).toContainText('今天休息')
  await app.lookup.save.click()
  await app.lookup.back.click()
  // 离开再回来，图片和结果都还在
  await app.reopen()
  await app.lookup.historyItems.first().click()
  await expect(app.lookup.meaning).toContainText('今天休息')
  await expect(app.lookup.result.locator('img').first()).toHaveAttribute('src', /^data:image/)
  expect(services.chats).toHaveLength(3)
})

test('没有网时查不到，说清楚；连上以后再查一次就有', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.start('/lookup')
  services.full = true
  await app.lookup.ask('夕立')
  await expect(app.lookup.error).toBeVisible({ timeout: 15_000 })
  services.full = false
  await app.lookup.retry.click()
  await expect(app.lookup.meaning).toContainText('夕立的意思')
})

test('试一句：说出几秒、多少钱，不存', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.settings.go('models')
  await app.settings.model('text').click()
  await app.settings.trialRun.click()
  await expect(app.settings.trial).toHaveAttribute('data-state', 'done')
  await expect(app.settings.trial).toContainText('整句的译文。')
  await expect(app.settings.trial).toContainText('0.004')
  await app.settings.trialRun.click()
  await expect.poll(() => services.chats.length).toBe(2)
})
