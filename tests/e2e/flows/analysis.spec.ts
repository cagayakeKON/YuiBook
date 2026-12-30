import type { Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { type FakeServices, GOOD } from '../../fakes/services.ts'
import { sentencesIn } from '../../fakes/writer.ts'
import { file, inlineBook } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import type { Reader } from '../pages/reader.ts'
import { expect, test, text } from '../test.ts'

/** 「女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。」最后一个词是第 15 个 */
const LINE = 'c001-0003'
const LAST = 15
const NEXT = 'c001-0004'
/** 点一句直接看解释，不念 */
async function open(app: App) {
  const reader = await app.openBook('yume')
  await reader.tapTo('quiet')
  await reader.turnTo(LINE)
  await reader.word(LINE, LAST).click()
  await reader.startsAtTop(LINE)
  return reader
}
const toEnd = async (reader: Reader) => {
  await reader.scrollTo(99_999)
  await expect.poll(reader.scrolled).toBeGreaterThan(20)
}
const isSide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 960
/** 从现在起，每画一帧记一次译文下面滚到了哪里 */
const watchScroll = (page: Page) =>
  page.evaluate(() => {
    const seen: number[] = []
    Object.assign(window, { scrolls: seen })
    const look = () => {
      const at = document.querySelector('[data-study]')?.scrollTop
      if (at !== undefined) seen.push(Math.round(at))
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
const scrolls = (page: Page) => page.evaluate(() => (window as unknown as { scrolls: number[] }).scrolls.splice(0))
const askedIn = (services: FakeServices) => services.chats.map(sentencesIn).filter((s) => s.length)

test.describe('点开一句，都从译文和第一个词看起', () => {
  test('点最后一个词、再点同一句、关掉再开，都不停在上次的地方，也不先闪一下', async ({ app, page }) => {
    const reader = await open(app)
    await watchScroll(page)
    for (let n = 0; n < 2; n++) {
      await toEnd(reader)
      const { x, y } = (await reader.word(LINE, LAST).boundingBox()) ?? { x: 0, y: 0 }
      await scrolls(page)
      await reader.word(LINE, LAST).click()
      await expect.poll(reader.scrolled).toBe(0)
      await reader.startsAtTop(LINE)
      // 滚走以后只变一次，直接到最上面，中间没有停在别处
      const path = (await scrolls(page)).filter((v, i, all) => v !== all[i - 1])
      expect(path.at(-1)).toBe(0)
      expect(path.length).toBeLessThanOrEqual(2)
      // 正文没有动
      const after = (await reader.word(LINE, LAST).boundingBox()) ?? { x: 9e9, y: 9e9 }
      expect([Math.abs(after.x - x) < 2, Math.abs(after.y - y) < 2]).toEqual([true, true])
    }
    await toEnd(reader)
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    await reader.word(LINE, LAST).click()
    await reader.startsAtTop(LINE)
  })

  test('从笔记、语法里点上一句、下一句，也回到开头，回到词语', async ({ app }) => {
    const reader = await open(app)
    for (const part of ['note', 'grammar', 'structure'] as const) {
      await reader.see(part)
      await reader.scrollTo(99_999)
      await reader.nextSentence.click()
      await reader.startsAtTop(NEXT)
      await reader.see('note')
      await reader.scrollTo(99_999)
      await reader.previousSentence.click()
      await reader.startsAtTop(LINE)
    }
  })

  test('收起过词语，点开下一句又展开；句子结构、语法收起过的还收着', async ({ app, page }) => {
    test.skip(!isSide(page), '上下分开时没有这几个标题')
    const reader = await open(app)
    await reader.folds.grammar.click()
    await expect(reader.grammarItems).toHaveCount(0)
    await reader.folds.words.click()
    await expect(reader.cells).toHaveCount(0)
    await reader.nextSentence.click()
    await reader.startsAtTop(NEXT)
    await expect(reader.folds.structure).toHaveAttribute('aria-expanded', 'true')
    await reader.previousSentence.click()
    await expect(reader.folds.grammar).toHaveAttribute('aria-expanded', 'false')
    await app.reopen()
    await reader.turnTo(LINE)
    await reader.word(LINE, 0).click()
    await expect(reader.folds.grammar).toHaveAttribute('aria-expanded', 'false')
    await reader.see('grammar')
    await expect(reader.grammarItems.first()).toBeVisible()
  })

  test('慢慢查到的也从头看起；查到以后不再滚。先问的后到，不会换掉正在看的', async ({ app, page, services }) => {
    test.slow()
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    await app.openImport.click()
    await app.importing.paste.click()
    await app.importing.text.fill('母が駅で古い友だちに会った。\n先生が雪の山を長い間見ていた。\n雨が降る。')
    await app.importing.language('ja').click()
    await app.importing.submit.click()
    const { reader } = app
    await expect(reader.root).toHaveAttribute('data-state', 'ready')
    await reader.tapTo('quiet')
    services.thinking = 1500
    await reader.turnTo('c001-0001')
    await watchScroll(page)
    await reader.word('c001-0001', 0).click()
    await expect(reader.explain.asking).toBeVisible()
    // 还没查到就去看下一句，那一句先查到
    services.thinking = 0
    await reader.nextSentence.click()
    await expect(reader.translation).toContainText('「先生')
    await reader.startsAtTop('c001-0002')
    await reader.pickWord('山')
    const before = await reader.scrolled()
    await page.waitForTimeout(1800)
    await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
    await expect(reader.translation).toContainText('「先生')
    await expect(reader.picked).toHaveAttribute('data-id', '山')
    expect(await reader.scrolled()).toBe(before)
    expect((await scrolls(page)).every((y) => y === 0)).toBe(true)
    // 刚才那一句已经存好了，回去看不用再问
    const asked = askedIn(services).length
    await reader.previousSentence.click()
    await expect(reader.translation).toContainText('「母')
    await reader.startsAtTop('c001-0001')
    expect(askedIn(services)).toHaveLength(asked)
  })

  test('重新解释时自己滚到了别处，新的来了也不拉回去', async ({ app, services }) => {
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    const reader = await open(app)
    services.thinking = 1200
    await reader.menu('Explain')
    await reader.scrollTo(60)
    const top = await reader.scrolled()
    expect(top).toBeGreaterThan(0)
    await expect(reader.translation).toContainText('的译文。')
    expect(askedIn(services)).toHaveLength(1)
    expect(await reader.scrolled()).toBe(top)
  })

  test('连续朗读自己走到下一句时，手机上还停在正看的那一样', async ({ app, page, services }) => {
    test.skip(isSide(page), '右边一栏没有标签')
    services.pace = 0.1
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    const reader = await app.openBook('rasho')
    await reader.tapTo('onward')
    await reader.turnTo('c001-0001')
    await reader.word('c001-0001', 0).click()
    await app.speech.ai.click()
    await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0001')
    await reader.tab('grammar').click()
    await expect(reader.analysis).not.toHaveAttribute('data-id', 'c001-0001')
    await expect(reader.tab('grammar')).toHaveAttribute('aria-selected', 'true')
  })
})

test('译文一直在上面，下面自己滚；选词、念词、收藏都不让它跳', async ({ app }) => {
  const reader = await open(app)
  const place = async () => (await reader.translation.boundingBox())?.y
  const at = await place()
  await toEnd(reader)
  expect(await place()).toBe(at)
  await expect(reader.translation).toBeInViewport({ ratio: 0.98 })
  const cell = reader.cell('横たえている')
  await cell.scrollIntoViewIfNeeded()
  const top = await reader.scrolled()
  await reader.pickWord('横たえている')
  await reader.speakWord('横たえる').click()
  await cell.getByTestId(ids.reader.save).click()
  await expect(cell.getByTestId(ids.reader.save)).toHaveAttribute('aria-pressed', 'true')
  expect(await reader.scrolled()).toBe(top)
  expect(await reader.marked(LINE)).toEqual([LAST])
})

test('读到靠后的地方时转屏幕，解释不会自己关掉，选中的词还在', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('yume')
  await reader.tapTo('quiet')
  const deep = 'c001-0037'
  await reader.word(deep, 0).scrollIntoViewIfNeeded()
  await reader.word(deep, 0).click()
  await reader.startsAtTop(deep)
  await reader.tapCell(reader.cells.first())
  const picked = await reader.picked.getAttribute('data-id')
  // 转过去、还没有重新排版时，整章忽然变矮，浏览器会自己往回滚一截。不是每次都碰得上，这里让它一定发生
  await reader.scroller.evaluate((el) => addEventListener('resize', () => el.scrollTo(0, 0)))
  for (const [width, height] of [
    [1024, 768],
    [390, 844],
    [1180, 820],
    [820, 1180],
  ] as const) {
    // 应用自己滚过以后不到一秒内的都不算用户滚的，等它过去
    await page.waitForTimeout(1000)
    await page.setViewportSize({ width, height })
    await expect(reader.grip).toBeVisible({ visible: width > height })
    await expect(reader.analysis).toHaveAttribute('data-id', deep)
    await expect(reader.picked).toHaveAttribute('data-id', picked ?? '')
    await expect(reader.word(deep, 0)).toBeInViewport()
  }
})

test('助词和它前面的词写在一行里，不会一个字一行；按钮不压住字', async ({ app, page }) => {
  const reader = await open(app)
  const { height } = page.viewportSize() ?? { height: 844 }
  for (const width of isSide(page) ? [1180, 1000] : [360, 390, 430]) {
    await page.setViewportSize({ width, height })
    await expect(reader.particles.first()).toBeAttached()
    await expect.poll(() => reader.particles.evaluateAll((all) => all.map((e) => e.querySelector('.lemma')).flatMap((e) => (e && e.clientHeight < Number.parseFloat(getComputedStyle(e).lineHeight) * 1.5 ? [] : [`${e?.textContent}`])))).toEqual([])
    expect(await reader.crowded()).toEqual([])
  }
})

test('很长的译文从第一行看起，自己能滚到最后，下面的词语还有地方', async ({ app, page }) => {
  const reader = await open(app)
  await reader.menu('Edit')
  await reader.edit.translation.fill('那个女人把一头长长的头发铺在枕头上面，脸就静静地躺在头发的中间。'.repeat(9))
  await reader.edit.save.click()
  await expect(reader.edit.dialog).toBeHidden()
  const box = reader.translationBox
  const size = () => box.evaluate((e) => ({ top: e.scrollTop, room: e.clientHeight, all: e.scrollHeight }))
  await expect.poll(async () => size().then((s) => s.all > s.room + 40)).toBe(true)
  expect((await size()).top).toBe(0)
  await expect(reader.cells.first()).toBeInViewport({ ratio: 0.9 })
  expect((await reader.study.boundingBox())?.height).toBeGreaterThan(isSide(page) ? 300 : 90)
  // 键盘走得到，也滚得到最后
  await box.focus()
  await page.keyboard.press('End')
  await expect.poll(async () => size().then((s) => s.top + s.room >= s.all - 2)).toBe(true)
  expect(await reader.scrolled()).toBe(0)
})

test('同一句有两个一样的字，点哪个就标哪个；查询回来还是那一个', async ({ app }) => {
  const reader = await open(app)
  // 枕に、その中に：第 6 个和第 14 个
  for (const n of [14, 6]) {
    const cell = reader.analysis.getByTestId(ids.reader.particle).filter({ hasText: n === 6 ? '枕に' : 'その中に' })
    await cell.scrollIntoViewIfNeeded()
    await reader.tapCell(cell)
    expect(await reader.marked(LINE)).toEqual([n])
    const top = await reader.scrolled()
    await cell.getByTestId(ids.reader.wordLink).click()
    await expect(app.lookup.sheet).toBeVisible()
    await app.lookup.close.click()
    await expect(app.lookup.sheet).toBeHidden()
    await expect(cell).toHaveAttribute('data-on', 'true')
    expect(await reader.marked(LINE)).toEqual([n])
    expect(await reader.scrolled()).toBe(top)
  }
})

test.describe('句子结构和语法', () => {
  test('点一段，正文里标出那几个字，再点放开；下面不跳', async ({ app }) => {
    const reader = await open(app)
    await reader.see('structure')
    await expect(reader.structure).toBeVisible()
    const top = await reader.scrolled()
    for (const [text, words] of [
      ['女は', [0, 1]],
      ['敷いて', [7]],
    ] as const) {
      await reader.structurePart(text).click()
      await expect(reader.structurePart(text)).toHaveAttribute('aria-pressed', 'true')
      expect(await reader.marked(LINE)).toEqual(words)
    }
    await expect(reader.structurePart('女は')).toHaveAttribute('aria-pressed', 'false')
    expect(await reader.scrolled()).toBe(top)
    await reader.structurePart('敷いて').click()
    expect(await reader.marked(LINE)).toEqual([])
    await reader.see('grammar')
    await reader.grammarHere('横たえている').click()
    expect(await reader.marked(LINE)).toEqual([LAST])
  })
  test('语法不用一条一条点开，说明、例句都在；能单独收藏', async ({ app }) => {
    const reader = await open(app)
    await reader.see('grammar')
    const point = reader.grammarItems.first()
    await expect(point).toContainText('状态的持续')
    await expect(point).toContainText('窓が開いている。')
    await expect(point).toContainText('窗户开着。')
    await point.getByTestId(ids.reader.save).click()
    await expect(point.getByTestId(ids.reader.save)).toHaveAttribute('aria-pressed', 'true')
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'false')
  })
})

test('笔记：写着就存，离开输入框变回一段字，再改接着写', async ({ app, page }) => {
  const reader = await open(app)
  await reader.see('note')
  await expect(reader.note).toHaveCount(0)
  await reader.noteEdit.click()
  await expect(reader.note).toBeFocused()
  await reader.note.fill('头发铺开的样子，\n很好看。')
  await reader.noteFits()
  await page.keyboard.press('Tab')
  await expect(reader.note).toHaveCount(0)
  await expect(reader.noteText).toHaveText('头发铺开的样子，\n很好看。')
  await reader.noteEdit.click()
  await expect(reader.note).toHaveValue('头发铺开的样子，\n很好看。')
  await reader.note.press('End')
  await page.keyboard.type('记住')
  await reader.nextSentence.click()
  await reader.startsAtTop(NEXT)
  await expect(reader.note).toHaveCount(0)
  await reader.previousSentence.click()
  await reader.see('note')
  await expect(reader.noteText).toContainText('记住')
})

test('正在写笔记时转屏幕：换成另一种排法，写了的都在，接着写', async ({ app, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const reader = await open(app)
  await reader.menu('Note')
  await expect(reader.note).toBeFocused()
  await page.keyboard.type('写到一半')
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(reader.grip).toBeVisible()
  await expect(reader.note).toBeFocused()
  await page.keyboard.type('接着写')
  await expect(reader.note).toHaveValue('写到一半接着写')
  await reader.noteFits()
})

test.describe('上下分开', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 960, '电脑和横屏平板在右边')
  test('四个标签能用键盘换，各自记得滚到哪里；查词回来还在原来那一样', async ({ app, page }) => {
    const reader = await open(app)
    await reader.tab('words').focus()
    for (const [key, part] of [
      ['ArrowRight', 'structure'],
      ['ArrowRight', 'grammar'],
      ['End', 'note'],
      ['ArrowRight', 'words'],
      ['ArrowLeft', 'note'],
      ['Home', 'words'],
    ] as const) {
      await page.keyboard.press(key)
      await expect(reader.tab(part)).toBeFocused()
      await expect(reader.tab(part)).toHaveAttribute('aria-selected', 'true')
    }
    // 正文没有跟着方向键翻走
    await expect(reader.sentence(LINE)).toBeInViewport()
    await reader.scrollTo(120)
    await reader.see('structure')
    expect(await reader.scrolled()).toBe(0)
    await reader.see('words')
    expect(await reader.scrolled()).toBe(120)
    // 译文、标签一直都在
    await expect(reader.translation).toBeInViewport({ ratio: 1 })
    await expect(reader.tab('note')).toBeInViewport({ ratio: 1 })
  })
  test('朗读原句在正文那一边，上一句下一句在最下面，按得准', async ({ app }) => {
    const reader = await open(app)
    const box = async (x: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }) => (await x.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
    const [play, line, handle, before, after] = await Promise.all([reader.listenOnce, reader.translation, reader.handle, reader.previousSentence, reader.nextSentence].map(box))
    expect(play && handle && play.y + play.height <= handle.y + handle.height).toBe(true)
    expect(play && line && play.y + play.height < line.y).toBe(true)
    for (const b of [before, after]) {
      expect(b && line && b.y > line.y + line.height).toBe(true)
      expect(b?.height).toBeGreaterThanOrEqual(43.9)
    }
  })
  test('360x800 竖屏滚动模式轻点长句末词打开详解，原文该词完整可见且不被面板遮住，拖动分界线仍保持可见', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const reader = await app.openBook('yume')
    await reader.tapTo('quiet')
    const id = 'c001-0014'
    const lastWord = reader.sentence(id).getByTestId(ids.reader.word).last()
    await lastWord.scrollIntoViewIfNeeded()
    await lastWord.click()

    // 解释面板仍从译文和第一个词看起，不替用户选中所点末词
    await reader.startsAtTop(id)

    const checkVisible = async () => {
      const box = await lastWord.evaluate((el) => {
        const stage = el.closest('[data-reader-stage]')
        const head = stage?.querySelector('[data-reader-header]')?.getBoundingClientRect()
        const sheet = stage?.querySelector('[data-analysis-sheet]')?.getBoundingClientRect()
        const rects = [...el.getClientRects(), ...[...el.querySelectorAll('rt')].flatMap((rt) => [...rt.getClientRects()])].filter((r) => r.width > 0 && r.height > 0)
        return {
          headBottom: head?.bottom ?? 0,
          sheetTop: sheet?.top ?? 0,
          wordTop: Math.min(...rects.map((r) => r.top)),
          wordBottom: Math.max(...rects.map((r) => r.bottom)),
        }
      })
      expect(box.wordTop).toBeGreaterThanOrEqual(box.headBottom)
      expect(box.wordBottom).toBeLessThanOrEqual(box.sheetTop - 4)
      return box
    }

    await expect
      .poll(async () => {
        const box = await checkVisible()
        return box.wordBottom <= box.sheetTop - 4
      })
      .toBe(true)

    // 拖高分界线与点按切换分界线后，所点末词仍完整露在原文可视区域内
    await reader.handle.focus()
    for (let i = 0; i < 3; i++) await reader.handle.press('ArrowUp')
    await checkVisible()
    await reader.handle.click()
    await checkVisible()
    await reader.handle.press('Home')
    await checkVisible()
    await expect(reader.picked).toHaveCount(0)
    await expect(reader.translation).toBeVisible()
    expect(await reader.scrolled()).toBe(0)
    await reader.handle.press('End')
    await checkVisible()
    await reader.startsAtTop(id)
  })
})

test.describe('右边一栏', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 960, '手机上是上下分开')
  const across = (reader: Reader) =>
    reader.cells.evaluateAll((all) => {
      const [a, b] = all.map((e) => e.getBoundingClientRect())
      return a && b ? (Math.abs(a.y - b.y) < 1 ? 2 : 1) : 0
    })
  test('一栏还是两栏自己选：换句、换宽窄、重新打开都不变，选中的词也还在', async ({ app, page }) => {
    const reader = await open(app)
    await expect(reader.columns(2)).toHaveAttribute('aria-pressed', 'true')
    expect(await across(reader)).toBe(2)
    await reader.pickWord('髪')
    await reader.columns(1).click()
    await expect(reader.columns(1)).toHaveAttribute('aria-pressed', 'true')
    expect(await across(reader)).toBe(1)
    await expect(reader.picked).toHaveAttribute('data-id', '髪')
    expect(await reader.marked(LINE)).toEqual([3])
    await reader.nextSentence.click()
    await reader.startsAtTop(NEXT)
    expect(await across(reader)).toBe(1)
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 820 })
      expect(await across(reader)).toBe(1)
    }
    await app.reopen()
    await reader.turnTo(LINE)
    await reader.word(LINE, 0).click()
    await reader.startsAtTop(LINE)
    expect(await across(reader)).toBe(1)
    await reader.columns(2).click()
    expect(await across(reader)).toBe(2)
  })
  test('两栏拉到最窄、词很长，也还是两栏，不压住按钮，不超出格子', async ({ app }) => {
    const reader = await app.openBook('oz')
    await reader.tapTo('quiet')
    await reader.word('c001-0002', 0).click()
    await reader.startsAtTop('c001-0002')
    await reader.grip.press('End')
    await reader.grip.press('Home')
    for (const n of [2, 1] as const) {
      await reader.columns(n).click()
      expect(await across(reader)).toBe(n)
      expect(await reader.crowded()).toEqual([])
    }
  })
  test('右边一栏拖宽拖窄记得住，双击回到平时的宽', async ({ app }) => {
    const reader = await open(app)
    const width = async () => Math.round((await reader.analysis.boundingBox())?.width ?? 0)
    const usual = await width()
    expect(usual).toBeGreaterThanOrEqual(420)
    expect(usual).toBeLessThanOrEqual(444)
    await reader.grip.press('ArrowLeft')
    const wider = await width()
    expect(wider).toBeGreaterThan(usual)
    await app.reopen()
    await reader.turnTo(LINE)
    await reader.word(LINE, 0).click()
    await expect.poll(width).toBe(wider)
    await reader.grip.dblclick()
    await expect.poll(width).toBe(usual)
  })
  test('没有标签页，译文后面也没有图', async ({ app }) => {
    const reader = await open(app)
    await expect(reader.tab('words')).toHaveCount(0)
    expect(await reader.analysis.evaluate((panel) => [...panel.querySelectorAll('*')].filter((e) => e.matches('img, picture, canvas, video') || getComputedStyle(e).backgroundImage.includes('url(')).length)).toBe(0)
    await expect(reader.columns(1)).toHaveText(text('reader', 'study.one'))
  })
})

test('句子结构和译文还原原书行内图片', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(inlineBook()))
  await app.importing.submit.click()
  const r = app.reader
  await expect(r.root).toHaveAttribute('data-state', 'ready')
  await r.tapTo('quiet')
  await r.word('c001-0002', 0).click()
  await expect(r.translation.locator(r.picture.glyph)).toBeVisible()
  await r.see('structure')
  await expect(r.structureSource.locator(r.picture.glyph)).toBeVisible()
  await expect(r.structureSource).not.toContainText('\ufffc')
  const part = r.structurePart('この本はＹ\ufffcＩＢＡです。')
  await part.click()
  await expect(part).toHaveAttribute('aria-pressed', 'true')
  expect(services.chats.flatMap(sentencesIn).filter((s) => s.includes('[[IMG_1]]'))).toHaveLength(1)
})
