import type { Locator } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { type FakeServices, GOOD } from '../../fakes/services.ts'
import type { App } from '../pages/app.ts'
import type { Reader } from '../pages/reader.ts'
import { expect, test } from '../test.ts'

/** 「女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。」里的一个词 */
const LINE = 'c001-0003'
async function open(app: App, text: string) {
  const { reader } = app
  if (!(await reader.analysis.isVisible())) {
    await reader.turnTo(LINE)
    await reader.word(LINE, 0).click()
    if (await reader.actions.isVisible()) await reader.explainAction.click()
    await expect(reader.analysis).toBeVisible()
  }
  await reader.pickWord(text)
  return reader.cell(text)
}
const tagsOf = (card: Locator) => card.getByTestId(ids.word.tags)
const formOf = (card: Locator) => card.getByTestId(ids.word.form)

test('收藏单词自动补充例句，关闭设置后保留缓存和手动补充入口', async ({ app, page, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const toggle = page.getByTestId(ids.settings.autoWordStudy)
  const load = page.getByTestId(ids.favorites.wordLoad)
  await app.settings.go('models')
  await expect(toggle).toBeChecked()
  await app.start('/favorites')
  await app.favorites.open('瓜実顔')
  await expect(app.favorites.detail.extra).toContainText('瓜実顔的第一种意思')
  await expect(load).toHaveCount(0)
  expect(services.chats).toHaveLength(1)
  await app.favorites.leave()
  await app.settings.go('models')
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await app.settings.dismiss()
  await app.nav.favorites.click()
  await expect(app.favorites.item('瓜実顔')).toBeVisible()
  await app.start('/favorites')
  await app.favorites.open('瓜実顔')
  await expect(app.favorites.detail.extra).toContainText('瓜実顔的第一种意思')
  await app.favorites.leave()
  await app.favorites.open('判然')
  await expect(load).toBeVisible()
  expect(services.chats).toHaveLength(1)
  await load.click()
  await expect(app.favorites.detail.extra).toContainText('判然的第一种意思')
  expect(services.chats).toHaveLength(2)
})

test('词表里写原形，读音在上，词性和重音是短标签；书里写成的别的样子和变形写在旁边', async ({ app }) => {
  await app.openBook('yume')
  const card = await open(app, '敷いて')
  await expect(card.locator('.lemma')).toHaveText('敷く')
  await expect(tagsOf(card).locator('[data-id]')).toHaveText(['五段', '0'])
  await expect(tagsOf(card)).toContainText('五段动词')
  const reading = card.locator('[data-reading]')
  await expect(reading).toHaveText('しく')
  const [above, word] = [await box(reading), await box(card.locator('.lemma'))]
  expect(above.y + above.height).toBeLessThanOrEqual(word.y + 1)
  // 全称给鼠标和读屏软件
  await expect(tagsOf(card)).toHaveAttribute('title', /五段动词.*重音 0/)
  await expect(formOf(card)).toHaveAttribute('data-id', '敷いて')
  await expect(formOf(card)).toContainText('て形')

  // 同时只选中一个，再点一下就放开
  const same = await open(app, '輪郭')
  await expect(tagsOf(same).locator('[data-id]')).toHaveText(['名', '0'])
  await expect(formOf(same)).toHaveCount(0)
  await expect(app.reader.picked).toHaveCount(1)
  await expect(app.reader.picked).toHaveAttribute('data-id', '輪郭')
  await app.reader.tapCell(same)
  await expect(app.reader.picked).toHaveCount(0)
})

test('应用开着时断了网，再打开书，词性、重音和音标还在', async ({ app }) => {
  await app.start()
  await app.goOffline(true)
  await app.shelf.menu('yume', 'Open')
  await expect(tagsOf(await open(app, '敷いて')).locator('[data-id]')).toHaveText(['五段', '0'])
})

test('标签用书的解释语言写，不跟着界面走', async ({ app }) => {
  await app.start()
  await app.shelf.menu('yume', 'Edit')
  await app.shelf.edit.explanation.click()
  await app.shelf.edit.explanationOption('en').click()
  await app.shelf.edit.save.click()
  await expect(app.shelf.edit.dialog).toBeHidden()
  await app.shelf.menu('yume', 'Open')
  const tags = tagsOf(await open(app, '敷いて'))
  await expect(tags).toHaveAttribute('lang', 'en')
  await expect(tags.locator('[data-id]')).toHaveText(['godan', '0'])
  await expect(tags).toContainText('godan verb')
})

test('以前收藏的单词也有标签和朗读按钮；查不到重音就不写', async ({ app }) => {
  await app.start('/favorites')
  if ((app.page.viewportSize()?.width ?? 0) < 600) {
    await app.favorites.display.click()
    await app.favorites.showTags.click()
    await app.favorites.doneDisplay.click()
  }
  const tags = (text: string) => app.favorites.row(text).getByTestId(ids.word.tags).locator('[data-id]')
  await expect(tags('瓜実顔')).toHaveText(['名', '0·4'])
  await expect(tags('判然')).toHaveText(['副'])
  // 手机单列在左侧，跨词头和释义两行。手机双列及宽屏在词头右侧。
  const [word, reading, speaker] = [await box(app.favorites.item('瓜実顔').locator('.word')), await box(app.favorites.item('瓜実顔').locator('.reading')), await box(app.favorites.speak('瓜実顔'))]
  const middle = speaker.y + speaker.height / 2
  if ((app.page.viewportSize()?.width ?? 0) < 600) {
    const meaning = await box(app.favorites.item('瓜実顔').locator('.meaning'))
    expect(speaker.x + speaker.width).toBeLessThanOrEqual(word.x)
    expect(middle).toBeGreaterThan(word.y)
    expect(middle).toBeLessThan(meaning.y + meaning.height)
    expect(Math.min(speaker.width, speaker.height)).toBeGreaterThanOrEqual(44)
    await app.favorites.columns(2)
    const dual = await box(app.favorites.item('瓜実顔').locator('.word'))
    const sound = await box(app.favorites.speak('瓜実顔'))
    expect(sound.x).toBeGreaterThanOrEqual(dual.x + dual.width - 1)
    expect(Math.min(sound.width, sound.height)).toBeGreaterThanOrEqual(44)
  } else {
    expect(speaker.x).toBeGreaterThanOrEqual(word.x + word.width - 1)
    expect(middle).toBeGreaterThan(reading.y)
    expect(middle).toBeLessThan(word.y + word.height)
  }
  // 看得见的小一点，外面还有一圈也点得到
  const more = await app.favorites.speak('瓜実顔').evaluate((el) => ['width', 'height'].map((k) => Number.parseFloat(getComputedStyle(el, '::after').getPropertyValue(k))))
  expect(Math.min(...more)).toBeGreaterThanOrEqual(44)
})

test('阅读、收藏、详情共用一份朗读，给 Gemini 发送原形的注音', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openBook('yume')
  await app.reader.tapTo('quiet')
  await open(app, '敷いて')
  await app.reader.speakWord('敷く').click()
  await app.speech.ai.click()
  const said = () => services.said.map((s) => s.input)
  const heard = async () => (await app.heard()).filter((h) => h.startsWith('AI')).length
  await expect.poll(said).toEqual(['しく'])
  await expect.poll(heard).toBeGreaterThan(0)

  const once = await heard()
  await app.reader.wordLink('敷く').click()
  await app.lookup.speak.click()
  await expect.poll(heard).toBeGreaterThan(once)

  await app.start('/favorites')
  expect(await heard()).toBe(0)
  await app.favorites.speak('敷く').click()
  await expect.poll(heard).toBeGreaterThan(0)
  expect(said()).toEqual(['しく'])
})

/** 粘贴一段文字当成一本书，点一句就解释。services 是假的 AI，要了才有 */
async function paste({ app }: { app: App; services: FakeServices }, words: string, lang: 'ja' | 'en') {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.paste.click()
  await app.importing.text.fill(words)
  await app.importing.language(lang).click()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.tapTo('quiet')
}
/** 点第一句里的一个词，等解释做好，看它的卡片 */
async function explained(app: App, at: string, lemma: string) {
  const word = app.reader.sentence('c001-0001').getByTestId(ids.reader.word).filter({ hasText: at }).first()
  await word.click()
  await expect(app.reader.translation).toContainText('的译文。')
  const card = app.reader.cells.filter({ has: app.page.locator('.lemma', { hasText: lemma }) }).first()
  if (!(await card.getAttribute('data-on'))) await app.reader.tapCell(card)
  await expect(card).toHaveAttribute('data-on', 'true')
  return card
}

test('分词认错的词，解释做好以后换成对的原形；关掉再打开也是对的', async ({ app, services }) => {
  await paste({ app, services }, '高校生はらいたいこんな感じだ。', 'ja')
  const card = await explained(app, 'はらいたい', 'だいたい')
  await expect(card.locator('.lemma')).toHaveText('だいたい')
  await expect(tagsOf(card).locator('[data-id]').first()).toHaveText('副')
  await expect(formOf(card)).toHaveAttribute('data-id', 'はらいたい')
  // 详情里查的也是对的词
  await app.reader.wordLink('だいたい').click()
  await expect(app.lookup.senses.first()).toContainText('「だいたい」的第一种意思')
  await app.lookup.back.click()
  const asked = services.chats.length
  await app.reopen()
  // 原文一个字也不改
  await expect.poll(() => app.reader.plain('c001-0001')).toBe('高校生はらいたいこんな感じだ。')
  await explained(app, 'はらいたい', 'だいたい')
  expect(services.chats).toHaveLength(asked)
})

/** 阅读设置里的“AI 自动修正分词”。默认关着 */
async function fixCuts(reader: Reader, on: boolean) {
  await reader.openSettings()
  await expect(reader.settings.recut).toBeChecked({ checked: !on })
  await reader.settings.recut.click()
  await expect(reader.settings.recut).toBeChecked({ checked: on })
  await reader.settings.close.click()
  await expect(reader.settings.panel).toBeHidden()
}

test('默认不修正切错的词，请求里也不问；在阅读设置里打开，重新解释后才换，关掉马上换回来', async ({ app, services }) => {
  const text = 'あいつとはもうくちきかない。'
  const id = 'c001-0001'
  await paste({ app, services }, text, 'ja')
  const { reader } = app
  const words = reader.sentence(id).getByTestId(ids.reader.word)
  const cut = () => words.allTextContents()
  const [before, after] = [
    ['くちき', 'か', 'ない'],
    ['くち', 'きかない'],
  ].map((list) => expect.arrayContaining(list))
  const asksCuts = () => services.chats.map((it) => JSON.stringify(it).includes('recuts'))
  await words.filter({ hasText: /^ない$/ }).click()
  await expect(reader.translation).toContainText('的译文。')
  expect(await cut()).toEqual(before)
  expect(asksCuts()).toEqual([false])
  await reader.close.click()
  // 只打开开关，不会自己再花钱问一次
  await fixCuts(reader, true)
  expect(await cut()).toEqual(before)
  await words.filter({ hasText: /^ない$/ }).click()
  await reader.menu('Explain')
  await expect.poll(cut).toEqual(after)
  expect(asksCuts()).toEqual([false, true])
  await reader.close.click()
  await fixCuts(reader, false)
  await expect.poll(cut).toEqual(before)
  expect(await reader.plain(id)).toBe(text)
  await app.reopen()
  await expect.poll(cut).toEqual(before)
  expect(asksCuts()).toEqual([false, true])
})

test('分词切错了地方的，解释做好以后重新切好；点中的词跟着换，关掉再打开也是对的', async ({ app, services }) => {
  const text = 'あいつとはもうくちきかない。'
  const id = 'c001-0001'
  await paste({ app, services }, text, 'ja')
  const { reader } = app
  const cut = () => reader.sentence(id).getByTestId(ids.reader.word).allTextContents()
  await expect.poll(cut).toEqual(expect.arrayContaining(['くちき', 'か', 'ない']))
  await fixCuts(reader, true)
  await reader.openTapSettings()
  await reader.settings.action('word').click()
  await reader.settings.close.click()
  // 还没有解释时点的是「ない」，重新切好以后，那里是「きかない」
  services.thinking = 600
  await reader
    .sentence(id)
    .getByTestId(ids.reader.word)
    .filter({ hasText: /^ない$/ })
    .click()
  await expect(reader.selection.note).toBeVisible()
  await expect(reader.selection.words).toContainText('利く的意思')
  await expect.poll(cut).toEqual(expect.arrayContaining(['くち', 'きかない']))
  await expect(reader.sentence(id).locator('[data-tapped]')).toHaveText('きかない')
  expect(await reader.plain(id)).toBe(text)
  // 收藏的是新切出来的词，正文里也标上
  await reader.selection.note.getByTestId(ids.reader.save).click()
  await expect(reader.sentence(id).getByTestId(ids.reader.word).filter({ hasText: 'きかない' })).toHaveAttribute('data-saved', 'true')
  const asked = services.chats.length
  await app.reopen()
  await expect.poll(cut).toEqual(expect.arrayContaining(['くち', 'きかない']))
  expect(await reader.plain(id)).toBe(text)
  expect(services.chats).toHaveLength(asked)
})

test('重新切词以后词的序号变了，仍是同一个词：缺的意思只补一次，不多花钱', async ({ app, services }) => {
  await paste({ app, services }, 'もうくちきかないと雪が言う。', 'ja')
  const { reader } = app
  await fixCuts(reader, true)
  await reader.openTapSettings()
  await reader.settings.action('word').click()
  await reader.settings.close.click()
  services.omitGloss = '雪'
  services.thinking = 400
  const words = reader.sentence('c001-0001').getByTestId(ids.reader.word)
  await words.filter({ hasText: '雪' }).click()
  await expect(reader.selection.note).toBeVisible()
  const fills = () => services.chats.filter((it) => JSON.stringify(it).includes('Only the words marked')).length
  await expect(words.filter({ hasText: 'きかない' })).toBeVisible()
  await expect.poll(fills).toBe(1)
  // 多问的那一次在收到以后马上就发，等它两个来回
  await app.page.waitForTimeout(1200)
  expect(fills()).toBe(1)
})

test('一句跨两页，点了后一页最后的词：解释回来重新切过，还停在这一页', async ({ app, services }) => {
  const filler = Array.from({ length: 260 }, (_, n) => `${['雪', '雨', '風', '花'][n % 4]}が降り、`).join('')
  await paste({ app, services }, `${filler}もうくちきかない。`, 'ja')
  const { reader } = app
  await fixCuts(reader, true)
  const words = reader.sentence('c001-0001').getByTestId(ids.reader.word)
  /** 点中的那个词现在在不在眼前 */
  const shown = (text: RegExp) =>
    words.filter({ hasText: text }).evaluate((e) => {
      const r = e.getClientRects()[0]
      return !!r && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1
    })
  for (let i = 0; i < 15 && !(await shown(/^ない$/)); i++) await reader.flip('ArrowRight')
  expect(await shown(/^ない$/)).toBe(true)
  services.thinking = 900
  await words.filter({ hasText: /^ない$/ }).click()
  await expect.poll(() => shown(/^ない$/)).toBe(true)
  await expect(words.filter({ hasText: 'きかない' })).toHaveCount(1)
  // 翻回去的动画也走完
  await app.page.waitForTimeout(700)
  expect(await shown(/きかない/)).toBe(true)
  expect(await reader.onPage()).not.toContain('c001-0001/0')
})

test('动词的每种意思写明自动词还是他动词', async ({ app, services }) => {
  await paste({ app, services }, '母が手紙を書く。', 'ja')
  // 注音夹在字中间，所以只找漢字
  await explained(app, '書', '書く')
  await app.reader.wordLink('書く').click()
  await expect(app.lookup.senses.filter({ hasText: '書く的第一种意思' }).getByTestId(ids.lookup.senseUse)).toHaveText('他动词')
})

test('英语的词有音标；书里写成别的样子，音标是原形的', async ({ app, services }) => {
  await paste({ app, services }, 'The rabbits danced in the garden.', 'en')
  const card = await explained(app, 'rabbits', 'rabbit')
  await expect(card.locator('[data-reading]')).toHaveText('/ˈræbɪt/')
  await expect(formOf(card)).toHaveAttribute('data-id', 'rabbits')
})

const box = async (target: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }) => {
  const at = await target.boundingBox()
  if (!at) throw new Error('没有画出来')
  return at
}
