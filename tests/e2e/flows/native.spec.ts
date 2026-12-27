import { GOOD } from '../../fakes/services.ts'
import { addBook } from '../accounts.ts'
import { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

async function native(app: App, lang: string) {
  await app.settings.go('look')
  await app.settings.native.click()
  await app.settings.nativeOption(lang).click()
  await app.settings.dismiss()
}
async function change(app: App, id: string, lang: string) {
  await app.shelf.menu(id, 'Edit')
  await app.shelf.edit.explanation.click()
  await app.shelf.edit.explanationOption(lang).click()
  await app.shelf.edit.save.click()
  await expect(app.shelf.edit.dialog).toBeHidden()
}

test.describe('日语系统', () => {
  test.use({ locale: 'ja-JP' })
  test('初次母语为日语，手选和重启都不改已有书', async ({ app }) => {
    await app.start()
    await app.settings.go('look')
    await expect(app.settings.native).toContainText('日本語')
    await app.settings.language.click()
    await app.settings.languageOption('zh-Hans').click()
    await expect(app.settings.native).toContainText('日本語')
    await app.settings.native.click()
    await app.settings.nativeOption('zh-Hans').click()
    await app.settings.dismiss()
    await app.reopen()
    await app.settings.go('look')
    await expect(app.settings.native).toContainText('简体中文')
    await app.settings.dismiss()
    await app.shelf.menu('yume', 'Edit')
    await expect(app.shelf.edit.explanation).toHaveText('日本語')
  })
})

test('粘贴第二步使用默认母语，草稿能重开，单书修改可以撤销', async ({ app }) => {
  await app.start()
  await native(app, 'ja')
  await app.openImport.click()
  await expect(app.importing.explanation).toHaveCount(0)
  await app.importing.paste.click()
  await expect(app.importing.explanation).toHaveText('日本語')
  await app.importing.text.fill('雨が降っている。')
  await app.importing.explanation.click()
  await app.importing.explanationOption('en').click()
  await app.importing.cancel.click()
  await app.openImport.click()
  await expect(app.importing.explanation).toHaveText('English')
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  await app.reader.back.click()
  await app.shelf.menu(id, 'Edit')
  await expect(app.shelf.edit.explanation).toHaveText('English')
  await app.shelf.edit.explanation.click()
  await app.shelf.edit.explanationOption('ja').click()
  await expect(app.shelf.edit.hint).toHaveText(text('shelf', 'edit.changeLanguage'))
  await app.shelf.edit.save.click()
  await app.undo.click()
  await app.shelf.menu(id, 'Edit')
  await expect(app.shelf.edit.explanation).toHaveText('English')
})

test('书内与独立查询同一个词分开回答，历史和追问保留语言', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await change(app, 'yume', 'en')
  await app.shelf.menu('yume', 'Open')
  await app.reader.openLookUp()
  await app.lookup.ask('蜻蛉')
  await expect(app.lookup.meaning).toContainText('Meaning of')
  await app.lookup.question.fill('日常用吗')
  await app.lookup.askMore.click()
  await expect(app.lookup.answers.first()).toContainText('everyday conversation')
  await app.lookup.close.click()
  await app.reader.showHeader()
  await app.reader.back.click()
  await app.nav.lookup.click()
  await app.lookup.ask('蜻蛉')
  await expect(app.lookup.meaning).toContainText('意思')
  await app.lookup.back.click()
  await expect(app.lookup.history('蜻蛉')).toHaveCount(2)
  await app.nav.shelf.click()
  await native(app, 'ja')
  await app.nav.lookup.click()
  await app.lookup.history('蜻蛉').first().click()
  await expect(app.lookup.meaning).toContainText('意思')
  expect(services.chats).toHaveLength(3)
})

test('英文原文保存为英语解释，关闭后立刻重新加载仍然一致', async ({ app, services }) => {
  await app.start()
  await change(app, 'oz', 'en')
  await app.start('/read/oz')
  await app.reader.openQuietly('c001-0002')
  await expect(app.reader.translation).toHaveText(/[A-Za-z]{3}/)
  await app.start()
  await app.shelf.menu('oz', 'Edit')
  await expect(app.shelf.edit.explanation).toHaveText('English')
  await app.shelf.edit.cancel.click()
  await app.shelf.menu('yume', 'Edit')
  await expect(app.shelf.edit.explanation).toHaveText('简体中文')
  expect(services.chats).toHaveLength(0)
})

test('默认英语找不到时只读原书中文，不写查询历史和语言偏好', async ({ app, services }) => {
  await app.start()
  await native(app, 'en')
  await app.nav.lookup.click()
  await app.lookup.ask('瓜実顔')
  await expect(app.lookup.error).toBeVisible()
  await app.lookup.alternate('zh-Hans').click()
  await expect(app.lookup.error).toContainText('瓜子')
  await expect(app.lookup.language).toContainText('English')
  await app.lookup.back.click()
  await expect(app.lookup.historyItems).toHaveCount(0)
  expect(services.chats).toHaveLength(0)
})

test('阅读中的图片也跟随书的解释语言', async ({ app, services, page }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await change(app, 'alice', 'ja')
  await app.shelf.menu('alice', 'Open')
  await app.reader.openLookUp()
  const picture = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 200, height: 300 }).toDataURL('image/png').split(',')[1] ?? '')
  await app.lookup.imageFile.setInputFiles({ name: 'ok.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') })
  await expect(app.lookup.preview).toBeVisible()
  expect(services.chats).toHaveLength(0)
  await app.lookup.confirmImage.click()
  await expect(app.lookup.meaning).toContainText('今日はお休みです。')
  expect(services.chats).toHaveLength(1)
})

for (const lang of ['en', 'ja'] as const) {
  for (const id of ['yume', 'rasho', 'neko', 'ginga', 'oz', 'alice']) {
    test(`断网切换示例书 ${id} 到 ${lang}，只读预置解释`, async ({ app, services }) => {
      await app.start()
      await app.goOffline(true)
      await change(app, id, lang)
      await app.shelf.menu(id, 'Open')
      await expect(app.reader.root).toHaveAttribute('data-id', id)
      await app.reader.seeDetails('c001-0001', 0)
      if (id === 'yume') await expect(app.reader.translation).toHaveText(lang === 'en' ? 'I had a dream like this.' : '私はこんな夢を見ました。')
      else await expect(app.reader.translation).toHaveText(lang === 'en' ? /[a-z]{2}/i : /[ぁ-ん]/)
      expect(services.chats).toHaveLength(0)
    })
  }
  test(`断网切换到 ${lang}，四种示例和追问不请求 AI`, async ({ app, services }) => {
    await app.start()
    await app.goOffline(true)
    await native(app, lang)
    await app.nav.lookup.click()
    for (const kind of ['word', 'phrase', 'sentence', 'image'] as const) {
      await app.lookup.openPreset(kind)
      await expect(app.lookup.result).toHaveAttribute('data-kind', kind)
      await expect(app.lookup.meaning).not.toBeEmpty()
      if (kind === 'image') {
        const img = app.lookup.result.locator('img').first()
        await expect(img).toHaveAttribute('src', /^data:image/)
        await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
      }
      if (kind === 'word') await expect(app.lookup.meaning).toContainText(lang === 'en' ? 'a trace left' : '何かが終わった')
      await app.lookup.suggestions.first().click()
      await expect(app.lookup.answers.first()).toHaveAttribute('data-state', 'done')
      await app.lookup.back.click()
    }
    expect(services.chats).toHaveLength(0)
  })
}

test('正在看的句子换语言后等待点击，切回时复用已经付费的译文', async ({ app, context, services }) => {
  test.slow()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const id = await addBook(app)
  await expect(app.shelf.book(id)).toBeVisible()
  const other = new App(await context.newPage())
  try {
    await other.start()
    await app.shelf.menu(id, 'Open')
    await app.reader.tapTo('quiet')
    await app.reader.word('c002-0002', 0).click()
    await expect(app.reader.translation).toContainText('的译文。')
    await change(other, id, 'en')
    await expect(app.reader.explain.retry).toHaveText(text('explain', 'askSentence'))
    expect(services.chats).toHaveLength(1)
    await app.reader.explain.retry.click()
    await expect(app.reader.translation).toContainText('Translation of')
    await change(other, id, 'zh-Hans')
    await expect(app.reader.translation).toContainText('的译文。')
    await expect(app.reader.analysis).toHaveAttribute('data-id', 'c002-0002')
    expect(services.chats).toHaveLength(2)
  } finally {
    await other.page.close()
  }
})

test('另一标签页改语言时，在途请求按原价收尾，旧任务暂停且不占新语言的章节', async ({ app, context, services }) => {
  test.slow()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const id = await addBook(app)
  await expect(app.shelf.book(id)).toBeVisible()
  // 第一句能读时其余章节可能还在导入，等三章都能选，以免把导入任务算进解释任务。
  await expect(app.jobs.entry).toHaveCount(0)
  const send = Promise.withResolvers<void>()
  let calls = 0
  await context.route('**/api/v1/chat/completions', async (route) => {
    if (route.request().method() === 'POST') {
      calls++
      await send.promise
    }
    await route.fallback()
  })
  await app.shelf.menu(id, 'Prepare')
  await expect(app.prepare.chapter('c004').getByRole('checkbox')).toBeEnabled()
  await app.prepare.quick('all').click()
  await app.prepare.speed('fast').click()
  await app.prepare.start.click()
  await app.jobs.entry.click()
  await expect(app.jobs.rows.filter({ hasText: '简体中文' })).toHaveCount(3)
  const other = new App(await context.newPage())
  try {
    // 这本书第一章会同时发出四批，每批 0.004 美元。阻塞全部回复，切换后不应再发下一批。
    const inflight = 4
    await expect.poll(() => calls).toBe(inflight)
    await other.start()
    await change(other, id, 'en')
    await expect(app.jobs.row('paused')).toHaveCount(3)
    await expect(app.jobs.row('paused').first()).toContainText('简体中文')
    await expect(app.jobs.resumeAll).toHaveCount(0)
    send.resolve()
    await expect(app.jobs.row('paused').first()).toContainText('0.02 美元')
    await other.shelf.menu(id, 'Prepare')
    await expect(other.prepare.start).toBeEnabled()
    await other.prepare.cancel.click()
    await change(other, id, 'zh-Hans')
    await expect(app.jobs.resumeAll).toBeVisible()
    await expect(app.jobs.row('paused')).toHaveCount(3)
    expect(services.chats).toHaveLength(inflight)
    expect(calls).toBe(inflight)
  } finally {
    send.resolve()
    await other.page.close()
  }
})
