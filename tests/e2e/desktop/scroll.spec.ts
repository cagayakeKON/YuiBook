import { type FakeServices, GOOD } from '../../fakes/services.ts'
import { sentencesIn } from '../../fakes/writer.ts'
import { file, inlineBook, pairedBooks, resumeBook } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import type { Reader } from '../pages/reader.ts'
import { expect, test } from '../test.ts'

/** 电脑上用鼠标滚轮读 1,500 句的长章。这里真的是鼠标和宽屏，不是拉宽了的平板（2026-12-26） */
test.beforeEach(() => test.slow())
test('行内插图能点击预览、滚轮放大和还原', async ({ app, page, services }) => {
  const epub = inlineBook()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(epub))
  await app.importing.submit.click()
  const picture = app.reader.picture
  await picture.inline.first().click()
  const img = picture.dialog.getByRole('img')
  await expect(img).toBeVisible()
  await img.hover()
  const width = await img.evaluate((el) => el.getBoundingClientRect().width)
  await page.mouse.wheel(0, -300)
  await expect.poll(() => img.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(width * 1.5)
  await img.click()
  await expect.poll(() => img.evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(width)
  await page.keyboard.press('Escape')
  await expect(picture.dialog).toBeHidden()
  await app.reader.word('c001-0002', 0).click()
  await app.reader.explainAction.click()
  await expect(app.reader.translation).toContainText('的译文。')
  await expect(app.reader.translation.locator(picture.inline)).toBeVisible()
  await expect(app.reader.translation).not.toContainText('IMG_')
  await app.reader.see('structure')
  await expect(app.reader.structureSource).toContainText('この本はＹ')
  await expect(app.reader.structureSource).not.toContainText('\ufffc')
  await expect(app.reader.structureSource.locator(picture.glyph)).toBeVisible()
  expect(askedIn(services).flat().join('')).toContain('[[IMG_1]]')
})
const WIDE = { width: 1920, height: 960 }
const NARROW = { width: 1440, height: 900 }

const askedIn = (services: FakeServices) => services.chats.map(sentencesIn).filter((s) => s.length)
/** 打开长章，往下滚着读，停在第 at 句附近。点一句就看解释，不念 */
async function longChapter(app: App, at = 750): Promise<Reader> {
  const { reader } = app
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(pairedBooks().longChapters, 'paired-long.epub'))
  await expect(app.importing.chapters).toBeVisible({ timeout: 20_000 })
  await app.importing.submit.click()
  await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 25_000 })
  await reader.turnBy('scroll')
  await reader.tapTo('quiet')
  await reader.openTapSettings()
  await reader.settings.search('locate').click()
  await reader.settings.close.click()
  await reader.openFind()
  await reader.find.input.fill(`記録${at}）`)
  await reader.find.items.first().click()
  await expect(reader.find.panel).toBeHidden()
  await expect(reader.analysis).toBeHidden()
  await reader.rest()
  return reader
}
/** 按书里的顺序，没有重复。搜索标出来的那一句会一直留着，所以可以有一处不挨着 */
const inOrder = (drawn: number[]) => {
  expect(drawn).toEqual([...new Set(drawn)].sort((a, b) => a - b))
  expect(drawn.filter((n, i) => i > 0 && n !== (drawn[i - 1] ?? 0) + 1).length).toBeLessThanOrEqual(1)
}
const top = async (reader: Reader, { id, word }: { id: string; word: number }) => reader.topOf(id, word)
/** 点一个词看解释。返回点的那一刻它有多高 */
async function tap(reader: Reader, spot: { id: string; word: number }): Promise<number> {
  const before = await top(reader, spot)
  await reader.word(spot.id, spot.word).click()
  await expect(reader.sentence(spot.id)).toHaveAttribute('data-open', 'true')
  await expect(reader.analysis).toHaveAttribute('data-id', spot.id)
  return before
}

test('一直往下滚再马上往回滚：眼前从不空着，身后刚读过的不拆，停稳以后收回来，读到的那句不动', async ({ app, page }) => {
  await page.setViewportSize(WIDE)
  await app.start()
  const reader = await longChapter(app)
  const first = await reader.drawn()
  await reader.watchBlank()
  // 从第一份滚到至少隔着五份的地方
  await reader.wheel(8400)
  const down = await reader.drawn()
  expect((down.at(-1) ?? 0) - (first[0] ?? 0)).toBeGreaterThanOrEqual(6)
  // 记住现在画着的，往回滚两屏，它们还是原来的那几个
  await reader.scroller.evaluate((root) => {
    for (const e of root.querySelectorAll('article > [data-run]')) Object.assign(e, { old: true })
  })
  await reader.wheel(-1700)
  const kept = await reader.scroller.evaluate((root) => {
    const area = root.getBoundingClientRect()
    return [...root.querySelectorAll('article > [data-run]')]
      .filter((e) => {
        const r = e.getBoundingClientRect()
        return r.bottom > area.top && r.top < area.bottom
      })
      .every((e) => 'old' in e)
  })
  expect(kept).toBe(true)
  const { id } = await reader.inMiddle()
  const rested = await reader.rest()
  expect(rested.length).toBeLessThanOrEqual(8)
  inOrder(rested)
  await expect(reader.sentence(id)).toBeInViewport()
  const { blank, most } = await reader.blanks()
  expect(blank).toBe(0)
  expect(most).toBeLessThanOrEqual(14)
})

for (const [name, size] of [
  ['行宽不变的宽屏', WIDE],
  ['行会变窄的普通宽屏', NARROW],
] as const)
  test(`${name}：滚完马上点一句，点的词不动、右栏是这一句；换句、关上、拖分界都不跳`, async ({ app, page }) => {
    await page.setViewportSize(size)
    await app.start()
    const reader = await longChapter(app)
    const wide = await reader.lineWidth()
    await reader.wheel(2600)
    const spot = await reader.inMiddle()
    const before = await tap(reader, spot)
    await reader.rest()
    expect(Math.abs((await top(reader, spot)) - before)).toBeLessThanOrEqual(2)
    const narrow = await reader.lineWidth()
    if (size === WIDE) expect(Math.abs(narrow - wide)).toBeLessThanOrEqual(1)
    else expect(narrow).toBeLessThan(wide - 40)

    // 换成别的一句，正文不动
    await reader.nextSentence.click()
    await expect(reader.analysis).not.toHaveAttribute('data-id', spot.id)
    await reader.previousSentence.click()
    await expect(reader.analysis).toHaveAttribute('data-id', spot.id)
    await expect(reader.sentence(spot.id)).toBeInViewport()

    // 拖右栏的分界，正在看的那句还在眼前
    const grip = await reader.grip.boundingBox()
    if (!grip) throw new Error('没有分界')
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x - 120, grip.y + grip.height / 2, { steps: 6 })
    await page.mouse.up()
    await reader.rest()
    await expect(reader.sentence(spot.id)).toBeInViewport()

    // 关上以后，这一句还在眼前
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    await reader.rest()
    await expect(reader.sentence(spot.id)).toBeInViewport()
    expect(Math.abs((await reader.lineWidth()) - wide)).toBeLessThanOrEqual(1)
  })

test('还没有解释的书，回答很慢时马上换一句：右栏一直是后点的那句，每句只问一次，再点开不再问', async ({ app, page, services }) => {
  await page.setViewportSize(WIDE)
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await longChapter(app)
  services.thinking = 1500
  const spot = await reader.inMiddle()
  await tap(reader, spot)
  await expect(reader.explain.asking).toBeVisible()
  await reader.nextSentence.click()
  await expect(reader.analysis).not.toHaveAttribute('data-id', spot.id)
  const second = (await reader.analysis.getAttribute('data-id')) ?? ''
  await expect(reader.sentence(second)).toHaveAttribute('data-open', 'true')
  await expect(reader.explain.asking).toBeVisible()
  await expect(reader.translation).toContainText('的译文。', { timeout: 15_000 })
  await expect(reader.analysis).toHaveAttribute('data-id', second)
  await reader.close.click()
  await expect(reader.analysis).toBeHidden()
  await tap(reader, spot)
  await reader.startsAtTop(spot.id)
  // 应用会顺着往后备几句，但哪一句都不问第二次
  const asked = askedIn(services).flat()
  expect(asked.length).toBeGreaterThanOrEqual(2)
  expect(asked).toEqual([...new Set(asked)])
})

test('选了一段字再滚远，字和选区都还在；取消以后那几份收走', async ({ app, page }) => {
  await page.setViewportSize(WIDE)
  await app.start()
  const reader = await longChapter(app)
  const start = await reader.inMiddle()
  const box = await reader.word(start.id, start.word).boundingBox()
  if (!box) throw new Error('没有这个词')
  await page.mouse.move(box.x + 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 60, box.y + 260, { steps: 8 })
  await page.mouse.up()
  const picked = () => page.evaluate(() => getSelection()?.toString() ?? '')
  const text = await picked()
  expect(text.length).toBeGreaterThan(20)
  const held = await reader.scroller.evaluate(() => [getSelection()?.anchorNode, getSelection()?.focusNode].map((n) => Number(n?.parentElement?.closest<HTMLElement>('[data-run]')?.dataset.runIndex)))
  await reader.wheel(11_000)
  const far = await reader.rest()
  for (const run of held) expect(far).toContain(run)
  expect(await picked()).toBe(text)
  // 中间那一大段没有画出来的，只空着，不会一直越积越多
  expect(far.length).toBeLessThanOrEqual(14)
  await page.evaluate(() => getSelection()?.removeAllRanges())
  await reader.wheel(240)
  const released = await reader.rest()
  for (const run of held) expect(released).not.toContain(run)
})

test('浏览器先滚好、滚轮事件后到：也算人滚过，搜索标出来的那一句放开，它那一份跟着收走', async ({ app, page }) => {
  await page.setViewportSize(WIDE)
  await app.start()
  const reader = await longChapter(app)
  const marked = () => reader.scroller.evaluate((root) => root.querySelector<HTMLElement>('[data-located]')?.closest<HTMLElement>('[data-run]')?.dataset.runIndex ?? null)
  const run = Number(await marked())
  expect(run).toBeGreaterThan(0)
  await reader.scroller.evaluate(async (root) => {
    for (let i = 0; i < 40; i++) {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 4)))
      root.scrollTop += 240
      root.dispatchEvent(new WheelEvent('wheel', { deltaY: 240 }))
    }
  })
  expect(await reader.rest()).not.toContain(run)
  expect(await marked()).toBeNull()
})

test('一下子拖到远处：那里马上有字，记住的是那里，停下就退出再打开也回到那里', async ({ app, page }) => {
  await page.setViewportSize(WIDE)
  await app.start()
  const reader = await longChapter(app, 200)
  const id = (await reader.root.getAttribute('data-id')) ?? ''
  await reader.watchBlank()
  for (const part of [0.8, 0.35, 0.6]) {
    await reader.jumpTo(part)
    await expect(async () => {
      await reader.inMiddle()
    }).toPass()
  }
  expect((await reader.rest()).length).toBeLessThanOrEqual(8)
  expect((await reader.blanks()).blank).toBe(0)
  const at = await reader.firstInView()
  await reader.showHeader()
  await reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.cover(id).click()
  await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(reader.sentence(at)).toBeInViewport()
})

test('读到中间换字号、开关注音：正在读的那句还在眼前，滚回去也不漏', async ({ app, page }) => {
  await page.setViewportSize(NARROW)
  await app.start()
  const reader = await longChapter(app)
  await reader.wheel(1500)
  await reader.rest()
  // 向下滚动会收起顶栏。先让设置按钮回到视口，再记录调整字号前的位置。
  await reader.showHeader()
  await reader.rest()
  const { id } = await reader.inMiddle()
  await reader.openSettings()
  await reader.settings.larger.click()
  await reader.settings.larger.click()
  await reader.rest()
  await expect(reader.sentence(id)).toBeInViewport()
  await reader.settings.ruby.click()
  await reader.rest()
  await expect(reader.sentence(id)).toBeInViewport()
  await reader.settings.close.click()
  await reader.watchBlank()
  await reader.wheel(-2400)
  const rested = await reader.rest()
  inOrder(rested)
  expect((await reader.blanks()).blank).toBe(0)
})

test('停在长章中间连着的整页图上离开：再打开还是那张图，前后补齐时它不动', async ({ app, page }) => {
  await page.setViewportSize(NARROW)
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(resumeBook(), 'resume.epub'))
  await expect(app.importing.chapters).toBeVisible({ timeout: 20_000 })
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 25_000 })
  await reader.turnBy('scroll')
  const book = (await reader.root.getAttribute('data-id')) ?? ''
  const art = await reader.scrollToPair('記録660）')
  expect(art).not.toBe('')
  // 位置停一会儿才存
  await page.waitForTimeout(500)
  for (const cold of [false, true]) {
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    if (cold) await app.start()
    await app.shelf.cover(book).click()
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
    // 刚打开就是那张图；前后的正文补齐、估的高度换成量的以后，它也没有动
    await expect.poll(async () => (await reader.artInView()).block).toBe(art)
    const { top } = await reader.artInView()
    await reader.rest()
    const now = await reader.artInView()
    expect(now.block).toBe(art)
    expect(Math.abs(now.top - top)).toBeLessThanOrEqual(2)
    await page.waitForTimeout(500)
  }
})
