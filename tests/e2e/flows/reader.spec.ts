import { ids } from '@yuibook/web/src/testids.ts'
import type { Reader } from '../pages/reader.ts'
import { expect, test, text } from '../test.ts'

/** 句尾多占一点宽度，横屏和手机上后面的字都会换行 */
const NOTED = 'c001-0004'

test.describe('点一句，看解释', () => {
  test('打开示例书，选择朗读且详解后点一次同时解释并朗读', async ({ app }) => {
    await app.start()
    await app.shelf.read.click()
    await expect(app.reader.root).toHaveAttribute('data-id', 'yume')
    // 「第一夜」从上往下排。只查 writing-mode 看不出 WebKit 把整行旋转的错误。
    const upright = await app.reader.plateTitle.evaluate((title) => {
      const node = title.firstChild
      if (node?.textContent?.length !== 3) return false
      const glyph = (index: number) => {
        const part = document.createRange()
        part.setStart(node, index)
        part.setEnd(node, index + 1)
        return part.getBoundingClientRect()
      }
      const a = glyph(0)
      const b = glyph(1)
      const c = glyph(2)
      return b.top > a.top && c.top > b.top && Math.max(Math.abs(b.left - a.left), Math.abs(c.left - a.left)) < a.width / 2
    })
    expect(upright).toBe(true)

    await app.reader.tapTo('once')
    await app.reader.word('c001-0001', 1).click()

    await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0001')
    await expect(app.reader.translation).not.toBeEmpty()
    expect((await app.heard()).at(-1)).toMatch(/^录音 0/)
  })
  test('收起解释以后，正文还在原来的地方', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.seeDetails('c001-0002', 0)
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    await expect(reader.sentence('c001-0002')).toBeInViewport()
  })
  test('书的字体后来才装好，点开的解释也留在原来的地方', async ({ app, page }) => {
    let arrive = () => {}
    const fonts = new Promise<void>((done) => {
      arrive = done
    })
    await page.route(/\.woff2/, async (route) => {
      await fonts
      await route.continue()
    })
    const reader = await app.openBook('oz')
    await reader.openQuietly('c001-0002')
    const before = await reader.analysis.boundingBox()

    arrive()
    await page.evaluate(() => document.fonts.ready)

    // 换了字体，上面的字会重新换行
    await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.status === 'loaded'))).toBe(true)
    await expect.poll(async () => Math.abs(((await reader.analysis.boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2)
  })
  test('翻页时每一页上的每个词都点得到', async ({ app, page }) => {
    const reader = await app.openBook('yume')
    await reader.turnBy('pages')
    const pages = Number(/\/ (\d+)/.exec((await reader.folio.textContent()) ?? '')?.[1])
    expect(pages).toBeGreaterThan(1)
    for (let n = 1; n <= pages; n++) {
      await expect(reader.folio).toContainText(`${n} / ${pages}`)
      expect(await reader.untappable()).toEqual([])
      if (n < pages) await page.keyboard.press('ArrowRight')
    }
  })
  test('书的字体一直没有来，按下翻页也马上翻过去', async ({ app, page }) => {
    await page.route(/\.woff2/, () => new Promise<void>(() => undefined))
    const reader = await app.openBook('yume')
    await reader.turnBy('pages')
    const before = await reader.folio.textContent()
    await page.keyboard.press('ArrowRight')
    // 不等、不重试：按键处理完，就已经在下一页了
    expect(await reader.folio.textContent()).not.toBe(before)
  })
  test.describe('开着动画', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })
    test('向下拖关详解，退场途中点另一句仍用保存的分栏高度', async ({ app, page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const reader = await app.openBook('yume')
      await reader.tapTo('quiet')
      await reader.word('c001-0001', 0).click()
      await reader.handle.press('ArrowDown')
      const saved = await reader.handle.getAttribute('aria-valuenow')
      if (!saved) throw new Error('没有分栏高度')
      await reader.handle.hover()
      await page.mouse.down()
      await page.mouse.move(195, 800, { steps: 8 })
      await expect(reader.handle).not.toHaveAttribute('aria-valuenow', saved)
      // 在退场开始的同一帧点开下一句，避免慢机器等过 200ms 的退场时间。
      await reader.word('c001-0002', 0).evaluate((word) => {
        const holder = document.querySelector('[data-analysis-sheet]')?.parentElement
        if (!holder || !(word instanceof HTMLElement)) throw new Error('找不到详解或原文')
        const watch = new MutationObserver(() => {
          if (!holder.hasAttribute('data-leaving')) return
          watch.disconnect()
          word.click()
        })
        watch.observe(holder, { attributes: true, attributeFilter: ['data-leaving'] })
      })
      await page.mouse.up()
      await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
      await expect(reader.handle).toHaveAttribute('aria-valuenow', saved)
    })
    test('打开详解时字体才装好，原句也不被面板盖住', async ({ app, page }) => {
      const reader = await app.openBook('yume')
      await page.evaluate(() => document.fonts.ready)
      // 字体什么时候到说不准，所以一开始滑就告诉画面“装好了”，正好打在途中
      await reader.fontsArriveWhileScrolling()

      await reader.turnTo('c001-0015')
      await reader.seeDetails('c001-0015', 0)

      await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0015')
      // 横屏时解释在右边，和播放条不在一处
      if ((await reader.root.getAttribute('data-layout')) !== 'scroll') return
      await expect(reader.sound.bar).toBeHidden()
      await expect
        .poll(async () => {
          const [line, sheet] = await Promise.all([reader.word('c001-0015', 0).boundingBox(), reader.handle.boundingBox()])
          return !!line && !!sheet && line.y > 0 && line.y + line.height <= sheet.y
        })
        .toBe(true)
    })
  })
  test('没有这本书时，说明情况，能回书架', async ({ app }) => {
    await app.start('/read/nope')
    await expect(app.reader.missing).toBeVisible()
    await app.reader.missingBack.click()
    await expect(app.shelf.root).toBeVisible()
  })
})

test.describe('选一段字', () => {
  test('选几个词，看到这几个词的意思，可以拿去查', async ({ app, page }) => {
    const reader = await app.openBook('yume')
    await reader.select('c001-0003', 0, 2)
    await expect(reader.selection.note).toBeVisible()
    await expect(reader.selection.words.first()).toBeVisible()
    expect(await app.heard()).toEqual([])

    await reader.selection.ask.click()
    await expect(app.lookup.sheet).toBeVisible()
    // 书里没有这个词组，AI 又还没有接上
    await expect(app.lookup.error).toContainText('女は長い')
    if ((page.viewportSize()?.width ?? 0) < 600) {
      await app.lookup.sheet.getByTestId(ids.explain.settings).click()
      await expect(app.settings.page).toBeVisible()
      await expect(app.settings.dialog).toHaveCount(0)
      await app.settings.back.click()
      await expect(app.settings.root).toHaveCount(0)
      await expect(app.lookup.sheet).toBeVisible()
      await expect(app.lookup.error).toContainText('女は長い')
    }
  })
  for (const [what, letters, on] of [
    ['词开头的一个字', '瓜', '瓜'],
    ['词中间的一个字', '実', '実'],
    ['词最后的一个字', '顔', '顔'],
    // 安卓上按在字的右半边，系统选的是后面那个字，或者这个字的注音
    ['后面的下一个词', 'を', '顔'],
    ['上面的注音', 'うりざねがお', '顔'],
  ] as const)
    test(`长按只选到${what}，自动选上手指按着的整个词`, async ({ app }) => {
      const reader = await app.openBook('yume')
      await reader.selectText('c001-0003', letters, { on })
      await expect.poll(reader.pickedText).toBe('瓜実顔')
      await expect(reader.selection.words).toHaveCount(1)
      await expect(reader.selection.words).toHaveAttribute('data-id', '瓜実顔')
      // 补上以后选区又变了一次，浮层还在，选的还是这个词
      await app.page.waitForTimeout(600)
      await expect(reader.selection.note).toBeVisible()
      expect(await reader.pickedText()).toBe('瓜実顔')
    })
  test('选着一个词再长按另一个，换成新的；拖手柄时不会换到手指碰着的词', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.selectText('c001-0003', '郭')
    await expect(reader.selection.words).toHaveAttribute('data-id', '輪郭')
    await reader.selectText('c001-0003', '実')
    await expect(reader.selection.words).toHaveAttribute('data-id', '瓜実顔')
    await expect.poll(reader.pickedText).toBe('瓜実顔')
    // 开头没变，只有后面短了：手柄在下一个词那里，手指碰着的是它
    await reader.selectText('c001-0003', '瓜実', { on: 'を' })
    await app.page.waitForTimeout(600)
    expect(await reader.pickedText()).toBe('瓜実顔')
    await expect(reader.selection.words).toHaveAttribute('data-id', '瓜実顔')
  })
  test('自己拖到了几个词，或者用鼠标选，选了哪几个字就是哪几个字', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.selectText('c001-0003', '実顔をその')
    await expect(reader.selection.note).toBeVisible()
    await app.page.waitForTimeout(600)
    expect(await reader.pickedText()).toBe('実顔をその')
    await app.page.keyboard.press('Escape')
    await expect(reader.selection.note).toBeHidden()

    await reader.selectText('c001-0003', '実', { by: 'mouse' })
    await expect(reader.selection.words).toHaveAttribute('data-id', '瓜実顔')
    await app.page.waitForTimeout(600)
    expect(await reader.pickedText()).toBe('実')
  })
  test('正在播放时也能选', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.toggleSound()
    await expect(reader.sentence('c001-0001')).toHaveAttribute('data-on', 'true')
    await reader.select('c001-0001', 0, 1)
    await expect(reader.selection.note).toBeVisible()
  })
  test('从选中的字，看整句的解释', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.select('c001-0002', 0, 1)
    await reader.selection.sentence.click()
    await expect(reader.selection.note).toBeHidden()
    await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
  })
})

test.describe('读到哪里记到哪里', () => {
  test('关掉再打开，还在原来的那一句', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.openFind()
    await reader.find.input.fill('百年待って')
    await reader.find.items.first().click()
    const id = await reader.analysis.getAttribute('data-id')
    await expect(reader.sentence(id ?? '')).toBeInViewport()

    await app.reopen()

    await expect(reader.sentence(id ?? '')).toBeInViewport()
    expect(await app.heard()).toEqual([])
  })
})

test.describe('收藏和笔记', () => {
  test('收藏这一句；取消以后，提示里可以撤销', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.seeDetails('c001-0001', 0)
    await reader.saveSentence.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'true')
    await expect(app.toast).toContainText(text('common', 'message.favorited'))
    await reader.saveSentence.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'false')

    await app.undo.click()

    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'true')
  })
  test('写了笔记，关掉再打开还在，句尾有一个点', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.seeDetails('c001-0002', 0)
    await reader.menu('Note')
    await expect(reader.note).toBeFocused()
    await reader.note.fill('这里记一下')

    await app.reopen()

    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-noted', 'true')
    await reader.seeDetails('c001-0002', 0)
    await reader.see('note')
    await expect(reader.noteText).toHaveText('这里记一下')
  })
  test('写一条笔记，句尾的点不占位置，正文一个词都不动', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.turnTo(NOTED)
    const before = await reader.wordPlaces()
    await reader.openQuietly(NOTED)
    await reader.menu('Note')
    await reader.note.fill('这里记一下')
    await reader.close.click()

    await expect(reader.sentence(NOTED)).toHaveAttribute('data-noted', 'true')
    await expect.poll(() => reader.wordPlaces()).toEqual(before)
  })
})

test.describe('改原文', () => {
  test('同一句的两个「色」可以单独编辑，第一处保持原义', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.openQuietly('c001-0004')
    await reader.menu('Edit')
    await reader.edit.words.click()
    const before = await reader.edit.meaning('12,13').inputValue()
    await reader.edit.meaning('24,25').fill('唇色')
    await reader.edit.save.click()
    await expect(reader.edit.dialog).toBeHidden()
    // 此时上次保存的撤销提示还在，重新打开的菜单仍然可以操作。
    await expect(app.undo).toBeVisible()
    await reader.menu('Edit')
    await reader.edit.words.click()
    await expect(reader.edit.meaning('12,13')).toHaveValue(before)
    await expect(reader.edit.meaning('24,25')).toHaveValue('唇色')
    await reader.edit.cancel.click()
  })
  test('和下一句合并，再撤销', async ({ app }) => {
    const reader = await app.openBook('rasho')
    const second = (await reader.sentence('c001-0002').textContent()) ?? ''
    await reader.seeDetails('c001-0001', 0)
    await reader.menu('Merge')
    await expect(app.toast).toContainText(text('reader', 'merged'))
    await expect(reader.sentence('c001-0002')).toHaveCount(0)

    await app.undo.click()

    await expect(reader.sentence('c001-0002')).toHaveText(second)
  })
  test('删掉一句，再撤销', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.seeDetails('c001-0002', 0)
    await reader.menu('Delete')
    await expect(reader.sentence('c001-0002')).toHaveCount(0)
    await expect(reader.analysis).toBeHidden()
    await app.undo.click()
    await expect(reader.sentence('c001-0002')).toBeVisible()
  })
  test('改译文，马上看得到；原文清空就不让保存', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.seeDetails('c001-0001', 0)
    await reader.menu('Edit')
    await reader.edit.text.fill('')
    await reader.edit.save.click()
    await expect(reader.edit.dialog).toBeVisible()
    await expect(reader.edit.text).toHaveAttribute('aria-invalid', 'true')

    await reader.edit.text.fill('ある日の朝の事である。')
    await reader.edit.translation.fill('某天早上的事。')
    await reader.edit.save.click()

    await expect(reader.edit.dialog).toBeHidden()
    await expect(reader.translation).toHaveText('某天早上的事。')
  })
})

test('按回车把一句拆成两句，再撤销', async ({ app }) => {
  const reader = await app.openBook('rasho')
  const next = (await reader.sentence('c001-0002').textContent()) ?? ''
  await reader.seeDetails('c001-0001', 0)
  await reader.menu('Edit')
  await reader.edit.text.fill('ある日の暮方の事である。\nひどい雨が降っていた。')
  await expect(reader.edit.merge).toBeDisabled()
  await expect(reader.edit.remove).toBeDisabled()
  await expect(reader.edit.split).toHaveAttribute('data-state', '2')
  await reader.edit.save.click()
  await expect(reader.edit.dialog).toBeHidden()
  await expect(reader.text).toContainText('ひどい雨が降っていた。')
  await expect(reader.sentence('c001-0002')).toHaveText(next)

  await app.undo.click()
  await expect(reader.text).not.toContainText('ひどい雨が降っていた。')
})

test.describe('听', () => {
  test('按播放就一句句往下读，正在读的那句标出来', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.toggleSound()
    await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
    await reader.sound.next.click()
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  })
  test('播放暂停双向变形时保持按钮和轨道位置', async ({ app, page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const reader = await app.openBook('yume')
    await reader.showBar()
    const { toggle, rail, bar } = reader.sound
    const glyph = toggle.locator('span[aria-hidden=true]').first()
    const shape = () => glyph.evaluate((el) => getComputedStyle(el, '::before').clipPath)
    const layout = async () => [await toggle.boundingBox(), await rail.boundingBox()]
    await expect(glyph).toBeVisible()
    await toggle.hover()
    const initial = await layout()
    const play = await shape()
    expect(await glyph.evaluate((el) => getComputedStyle(el, '::before').transitionProperty)).toContain('clip-path')
    await toggle.click()
    await expect(bar).toHaveAttribute('data-state', 'playing')
    await expect.poll(shape).not.toBe(play)
    await expect.poll(layout).toEqual(initial)
    await toggle.click()
    await expect(bar).toHaveAttribute('data-state', 'paused')
    await expect.poll(shape).toBe(play)
    await expect.poll(layout).toEqual(initial)
  })
  test('360 宽跳句、倍速和声音入口互不覆盖，时间轴仍能操作', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const reader = await app.openBook('yume')
    await reader.showBar()
    const { sound } = reader
    for (const button of [sound.previous, sound.toggle, sound.next, sound.open]) {
      await expect
        .poll(() =>
          button.evaluate((el) => {
            const { x, y, width: w, height: h } = el.getBoundingClientRect()
            return [
              [w / 2, h / 2],
              [2, h / 2],
              [w - 2, h / 2],
              [w / 2, 2],
              [w / 2, h - 2],
            ].every(([dx = 0, dy = 0]) => el.contains(document.elementFromPoint(x + dx, y + dy)))
          }),
        )
        .toBe(true)
    }
    expect(await sound.rail.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(44)
    await expect(sound.rate).toBeVisible()
    const play = await sound.toggle.boundingBox()
    expect(play && play.x + play.width / 2).toBeCloseTo(180, 0)
    await expect(sound.bar.locator('.lead button')).toHaveCount(1)
    await sound.toggle.click()
    await sound.next.click()
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
    await sound.open.click()
    await expect(sound.rateOption(1)).toHaveAttribute('aria-pressed', 'true')
    await sound.rateOption(1.25).click()
    await expect(sound.rateOption(1.25)).toHaveAttribute('aria-pressed', 'true')
    await sound.close.click()
    await expect(sound.panel).toBeHidden()
  })
  test('录音读完一句，自动到下一句', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.toggleSound()
    await expect(reader.sentence('c001-0001')).toHaveAttribute('data-on', 'true')
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  })
  test('没有录音和密钥时停在原句，可直接设置密钥', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.toggleSound()
    await expect(app.toast).toContainText(text('player', 'speech.why.key'))
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    await expect(app.speech.ask).toBeHidden()
    expect(await app.heard()).toEqual([])
    await app.undo.click()
    await expect(app.settings.key('openrouter').enter).toBeVisible()
  })
  test('逐句校对：调过的时间能一次还原，还能撤销', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.openAudioSettings()
    await reader.sound.correct.click()
    await expect(reader.correction.root).toBeVisible()
    const line = reader.correction.line('c001-0002')
    const before = (await line.textContent()) ?? ''
    await reader.correction.later('c001-0002').click()
    await expect(line).not.toHaveText(before)
    await expect(line).toHaveAttribute('aria-current', 'true')
    await expect(reader.correction.shift).toContainText('+0.2')
    await reader.correction.later('c001-0003').click()
    await expect(reader.correction.line('c001-0003')).toHaveAttribute('aria-current', 'true')
    await expect(reader.correction.reset).toContainText('2')
    await reader.correction.resetLine.click()
    await expect(reader.correction.reset).toContainText('1')
    await expect(line).not.toHaveText(before)
    await reader.correction.reset.click()
    await expect(line).toHaveText(before)
    await app.undo.click()
    await expect(line).not.toHaveText(before)
    await reader.correction.back.click()
    await expect(reader.correction.root).toBeHidden()
  })
})

test('轻点英文同句中重复出现的词，词卡和高亮跟随点中的位置', async ({ app }) => {
  await app.start()
  await app.openImport.click()
  const line = 'The rain stopped and the rain started again.'
  await app.importing.file.setInputFiles({ name: 'Rain.txt', mimeType: 'text/plain', buffer: Buffer.from(line) })
  await expect(app.importing.title).toHaveValue('Rain')
  await app.importing.submit.click()
  const reader = app.reader
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await reader.openTapSettings()
  await reader.settings.action('word').click()
  await reader.settings.close.click()
  const rain = reader
    .sentence('c001-0001')
    .getByTestId(ids.reader.word)
    .filter({ hasText: /^rain$/ })
  await expect(rain).toHaveCount(2)
  await rain.first().click()
  await expect(reader.selection.words).toHaveAttribute('data-at', String(line.indexOf('rain')))
  await rain.last().click()
  await expect(reader.selection.words).toHaveAttribute('data-at', String(line.lastIndexOf('rain')))
  await expect(rain.first()).not.toHaveAttribute('data-tapped', '')
  await expect(rain.last()).toHaveAttribute('data-tapped', '')
  await expect(reader.analysis).toBeHidden()
  expect(await reader.pickedText()).toBe('')
})

test('播放期间轻点查词，录音继续读到下一句', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.openTapSettings()
  await reader.settings.action('word').click()
  await reader.settings.close.click()
  await reader.toggleSound()
  await expect(reader.sentence('c001-0001')).toHaveAttribute('data-on', 'true')
  await reader.word('c001-0001', 1).click()
  await expect(reader.selection.words).toHaveAttribute('data-id', '夢')
  await expect(reader.root).toHaveAttribute('data-playback', 'playing')
  await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  await expect(reader.analysis).toBeHidden()
  expect(await reader.pickedText()).toBe('')
})

test('轻点正文或注音只查该词，切词和收起都不选中文字', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  await reader.openTapSettings()
  await reader.settings.action('word').click()
  await reader.settings.close.click()
  const id = 'c001-0003'
  await reader.turnTo(id)
  const word = reader.sentence(id).getByTestId(ids.reader.word).filter({ hasText: '瓜実顔' })
  // WebKit 将注音的命中目标报告为 ruby。按实际屏幕坐标点，不依赖浏览器选哪个节点。
  await word.scrollIntoViewIfNeeded()
  const rt = await word.locator('rt').first().boundingBox()
  if (!rt) throw new Error('未找到注音')
  await page.touchscreen.tap(rt.x + rt.width / 2, rt.y + rt.height / 2)
  await expect(reader.selection.words).toHaveCount(1)
  await expect(reader.selection.words).toHaveAttribute('data-id', '瓜実顔')
  await expect(word).toHaveAttribute('data-tapped', '')
  await expect(reader.selection.sentence).toHaveCount(0)
  await expect(reader.selection.copy).toHaveCount(0)
  expect(await reader.pickedText()).toBe('')
  const next = reader.sentence(id).getByTestId(ids.reader.word).filter({ hasText: '輪郭' })
  await next.click()
  await expect(reader.selection.words).toHaveAttribute('data-id', '輪郭')
  await expect(word).not.toHaveAttribute('data-tapped', '')
  await next.click()
  await expect(reader.selection.note).toBeHidden()
  await word.click()
  await expect(reader.selection.note).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reader.selection.note).toBeHidden()
  expect(await reader.pickedText()).toBe('')
  await reader.selectText(id, '実')
  await expect.poll(reader.pickedText).toBe('瓜実顔')
  await expect(reader.selection.sentence).toBeVisible()
})

test.describe('怎么看着舒服', () => {
  test('阅读播放条跟着纸色即时切换，跟随主题时随书换色', async ({ app, page }) => {
    const reader = await app.openBook('yume')
    if ((await reader.root.getAttribute('data-layout')) !== 'scroll') await reader.turnBy('scroll')
    await reader.showBar()
    const { bar, toggle, clock } = reader.sound
    const check = async () => {
      const [paper, primary] = await reader.text.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.getPropertyValue('--surface'), style.getPropertyValue('--primary')] as const
      })
      await expect(toggle).toHaveCSS('background-color', primary)
      await expect(clock).toHaveCSS('color', primary)
      expect(await bar.evaluate((el) => getComputedStyle(el, '::before').backgroundImage)).toContain(paper)
      if ((await bar.getAttribute('data-tall')) !== null) await expect(bar).toHaveCSS('background-color', paper)
      return primary
    }
    const day = await check()
    await reader.openSettings()
    await reader.settings.tab('color').click()
    await reader.settings.paper('dark').click()
    expect(await check()).not.toBe(day)
    const panel = () => bar.evaluate((el) => getComputedStyle(el.firstElementChild ?? el).backgroundColor)
    const night = await panel()
    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await panel()).toBe(night)
    await reader.settings.paper('white').click()
    await check()
    expect(await panel()).not.toBe(night)
    await reader.settings.paper('theme').click()
    const yume = await check()
    expect(yume).toBe(await app.color())
    await app.openBook('rasho')
    await reader.showBar()
    expect(await check()).not.toBe(yume)
  })

  test('纯白纸色独立于深色外观，跟随主题时预览和正文使用当前书的配色', async ({ app, page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    const reader = await app.openBook('yume')
    const paper = reader.root.locator('[data-paper]')
    const preview = page.getByTestId(ids.reader.sizePreview)
    const white = 'rgb(255, 255, 255)'
    const black = 'rgb(0, 0, 0)'
    await reader.openSettings()
    await reader.settings.tab('color').click()
    await reader.settings.paper('white').click()
    await expect(reader.settings.paper('white')).toHaveAttribute('aria-pressed', 'true')
    for (const target of [preview, paper, reader.settings.paper('white')]) {
      await expect(target).toHaveCSS('background-color', white)
      await expect(target).toHaveCSS('color', black)
    }
    await expect(reader.text).toHaveCSS('color', black)
    await app.openBook('oz')
    await expect(paper).toHaveCSS('background-color', white)
    await reader.openSettings()
    await reader.settings.tab('color').click()
    await reader.settings.paper('theme').click()
    await expect(reader.settings.paper('theme')).toHaveAttribute('aria-pressed', 'true')
    const colors = () =>
      page.evaluate(() => {
        const css = getComputedStyle(document.body)
        return { bg: css.backgroundColor, ink: css.color }
      })
    const oz = await colors()
    expect(oz.bg).not.toBe(white)
    for (const target of [preview, paper, reader.settings.paper('theme')]) {
      await expect(target).toHaveCSS('background-color', oz.bg)
      await expect(target).toHaveCSS('color', oz.ink)
    }
    const primary = await app.color()
    await app.openBook('yume')
    await expect(paper).toHaveAttribute('data-paper', 'theme')
    await expect.poll(app.color).not.toBe(primary)
    const yume = await colors()
    await expect(paper).toHaveCSS('background-color', yume.bg)
    await expect(reader.text).toHaveCSS('color', yume.ink)
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(colors).not.toEqual(yume)
    const light = await colors()
    await expect(paper).toHaveCSS('background-color', light.bg)
    await expect(reader.text).toHaveCSS('color', light.ink)
    await app.openBook('oz')
    await expect(paper).toHaveAttribute('data-paper', 'light')
  })

  test('纸色跨书共用，系统明暗变化只在下次开书时生效', async ({ app, page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    const reader = await app.openBook('yume')
    const paper = reader.root.locator('[data-paper]')
    await expect(paper).toHaveCSS('background-color', 'rgb(220, 215, 209)')
    await reader.openSettings()
    await reader.settings.tab('color').click()
    await reader.settings.paper('dark').click()
    await expect(page.getByTestId(ids.reader.sizePreview)).toHaveCSS('color', 'rgb(204, 204, 204)')
    await app.openBook('oz')
    await expect(paper).toHaveAttribute('data-paper', 'dark')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches)
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    await page.emulateMedia({ colorScheme: 'light' })
    await page.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches)
    await expect(paper).toHaveAttribute('data-paper', 'dark')
    await app.openBook('yume')
    await expect(paper).toHaveAttribute('data-paper', 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches)
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    await expect(paper).toHaveAttribute('data-paper', 'light')
    await app.openBook('oz')
    await expect(paper).toHaveAttribute('data-paper', 'dark')
  })
  test('字号、字体、假名和夜间纸色，关掉再打开还是这样', async ({ app }) => {
    const reader = await app.openBook('yume')
    const size = () => reader.text.evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize))
    const scheme = () => reader.page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
    const initial = await scheme()
    await expect(reader.text).toHaveCSS('color', 'rgb(0, 0, 0)')
    const old = await size()
    await reader.openSettings()
    await reader.settings.larger.click()
    await reader.settings.face('sans').click()
    await reader.settings.ruby.click()
    await reader.settings.tab('color').click()
    await reader.settings.paper('dark').click()

    const check = async () => {
      expect(await size()).toBe(old + 2)
      await expect(reader.text).toHaveAttribute('data-ruby', 'off')
      expect(await scheme()).toBe(initial)
      await expect(reader.text).toHaveCSS('color', 'rgb(204, 204, 204)')
      await expect(reader.root.locator('[data-paper]')).toHaveCSS('background-color', 'rgb(58, 58, 58)')
    }
    await check()
    await app.reopen()
    await check()
  })
  test('翻到下一页再翻回来；竖屏是往下滚', async ({ app }) => {
    const reader = await app.openBook('yume')
    if ((await reader.root.getAttribute('data-layout')) === 'scroll') {
      await reader.sentence('c001-0030').scrollIntoViewIfNeeded()
      await expect(reader.sentence('c001-0001')).not.toBeInViewport()
      await expect(reader.folio).not.toHaveText('0%')
      return
    }
    await expect(reader.sentence('c001-0001')).toBeInViewport()
    await reader.nextPage.first().click()
    await expect(reader.sentence('c001-0001')).not.toBeInViewport()
    await reader.previousPage.first().click()
    await expect(reader.sentence('c001-0001')).toBeInViewport()
    // 键盘和手指也能翻
    await reader.page.keyboard.press('ArrowRight')
    await expect(reader.sentence('c001-0001')).not.toBeInViewport()
    await reader.swipe('right')
    await expect(reader.sentence('c001-0001')).toBeInViewport()
    await reader.swipe('left')
    await expect(reader.sentence('c001-0001')).not.toBeInViewport()
  })
})

test.describe('翻页和滚动自己选', () => {
  test('安卓隐藏系统栏仅在阅读时生效，重开记住本机偏好', async ({ app, page }) => {
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.setProperty('--safe-top', '38px')
        document.documentElement.style.setProperty('--cutout-top', '28px')
      })
      Object.assign(window, {
        Capacitor: {
          getPlatform: () => 'android',
          Plugins: {
            YuiBook: {
              async setReaderImmersive({ hidden }: { hidden: boolean }) {
                document.documentElement.dataset.barsHidden = String(hidden)
              },
            },
          },
        },
      })
    })
    const reader = await app.openBook('yume')
    const toggle = page.getByTestId(ids.reader.hideSystemBars)
    const root = page.locator('html')
    const header = reader.root.locator('[data-reader-header]')
    const barY = () => header.evaluate((el) => el.getBoundingClientRect().bottom)
    const initial = await barY()
    await reader.openSettings()
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await expect(root).toHaveAttribute('data-bars-hidden', 'true')
    await expect.poll(barY).toBe(initial - 26)
    await root.evaluate((el) => el.style.setProperty('--cutout-top', '0px'))
    await expect.poll(barY).toBe(initial - 38)
    await reader.settings.close.click()
    await reader.back.click()
    await expect(root).toHaveAttribute('data-bars-hidden', 'false')
    await app.openBook('yume')
    await expect(root).toHaveAttribute('data-bars-hidden', 'true')
    await reader.openSettings()
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(root).toHaveAttribute('data-bars-hidden', 'false')
    await expect.poll(barY).toBe(initial)
  })

  test('按键滚动始终避开状态栏和手势条，按可读高度翻屏', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 850 })
    const reader = await app.openBook('yume')
    if ((await reader.root.getAttribute('data-layout')) !== 'scroll') await reader.turnBy('scroll')
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--safe-top', '38px')
      document.documentElement.style.setProperty('--safe-bottom', '22px')
    })
    const bounds = () =>
      reader.scroller.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return [box.top, innerHeight - box.bottom, el.clientHeight]
      })
    await expect.poll(bounds).toEqual([38, 22, 790])
    // 直接定位到正文，避开从封面进入第一段时的自动吸附。
    await reader.sentence('c001-0003').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
    const offset = () => reader.scroller.evaluate((el) => el.scrollTop)
    const start = await offset()
    await page.keyboard.press('PageDown')
    await expect.poll(offset).toBeCloseTo(start + 632, 0)
    await expect.poll(bounds).toEqual([38, 22, 790])
    await page.keyboard.press('PageUp')
    await expect.poll(offset).toBeCloseTo(start, 0)
  })

  test('翻页时，浏览器想看后面的字，也不会把整个画面推歪', async ({ app }) => {
    const reader = await app.openBook('yume')
    if ((await reader.root.getAttribute('data-layout')) === 'scroll') await reader.turnBy('pages')
    await reader.root.evaluate((root) => {
      for (const e of root.querySelectorAll('[data-sentence]')) e.scrollIntoView({ inline: 'center' })
    })
    expect(await reader.root.evaluate((root) => [root.scrollLeft, root.scrollTop, Math.round(root.getBoundingClientRect().left)])).toEqual([0, 0, 0])
    await reader.showBar()
    await expect(reader.sound.bar).toBeInViewport({ ratio: 1 })
  })
  const other = async (reader: Reader) => ((await reader.root.getAttribute('data-layout')) === 'scroll' ? 'pages' : 'scroll')

  test('换一种读法，还在原来的地方；关掉再打开还是这样', async ({ app }) => {
    const reader = await app.openBook('yume')
    const to = await other(reader)
    await reader.openQuietly('c001-0015')
    await reader.close.click()

    await reader.turnBy(to)

    const layout = to === 'scroll' ? 'scroll' : 'one'
    await expect(reader.root).toHaveAttribute('data-layout', layout)
    await expect(reader.sentence('c001-0015')).toBeInViewport()
    await expect(reader.folio).toHaveText(to === 'scroll' ? /%$/ : /\//)
    await app.reopen()
    await expect(reader.root).toHaveAttribute('data-layout', layout)
    await expect(reader.sentence('c001-0015')).toBeInViewport()
  })
  test('换了读法也能一直往下读，再读回来', async ({ app }) => {
    const reader = await app.openBook('yume')
    const to = await other(reader)
    await reader.turnBy(to)
    await expect(reader.plate).toBeInViewport()
    if (to === 'pages') {
      await reader.nextPage.click()
      await expect(reader.sentence('c001-0001')).toBeInViewport()
      await reader.swipe('left')
    } else {
      await reader.page.keyboard.press('ArrowRight')
      await reader.page.keyboard.press('ArrowRight')
    }
    await expect(reader.plate).not.toBeInViewport()
    await expect(reader.sentence('c001-0001')).not.toBeInViewport()
    for (let i = 0; i < 2; i++) await reader.page.keyboard.press('ArrowLeft')
    await expect(reader.plate).toBeInViewport()
  })
  test('换了读法再点开一句，点的词不动；收起来也不动', async ({ app }) => {
    const reader = await app.openBook('yume')
    const to = await other(reader)
    await reader.turnBy(to)
    await reader.page.keyboard.press('ArrowRight')
    // 收起解析以后停在哪里，用这一句量
    const id = 'c001-0003'
    await expect(reader.word(id, 0)).toBeInViewport()
    const before = await reader.topOf(id, 0)

    await reader.openQuietly(id)
    await expect(reader.analysis).toHaveAttribute('data-id', id)
    // 横屏时原句还在左边，竖屏时解析在正文下方
    if (to === 'scroll') expect(Math.abs((await reader.topOf(id, 0)) - before)).toBeLessThan(3)
    else await expect(reader.analysis).toBeInViewport({ ratio: 0.99 })

    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    expect(Math.abs((await reader.topOf(id, 0)) - before)).toBeLessThan(3)
  })
  test('手机横划翻到下一页后保留原句的解析，手动关闭后停在新页', async ({ app }) => {
    const reader = await app.openBook('yume')
    if ((await other(reader)) === 'scroll') return
    await reader.turnBy('pages')
    await reader.nextPage.click()
    await reader.openQuietly('c001-0002')
    await expect(reader.analysis).toBeInViewport()

    await reader.swipe('left')

    await expect(reader.sentence('c001-0002')).not.toBeInViewport()
    await expect(reader.analysis).toBeInViewport()
    await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    await expect(reader.folio).toHaveText(/^3 \//)
    await expect(reader.sentence('c001-0002')).not.toBeInViewport()
  })
})

test('在书里找：找不到时说明，换个词就找到', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.openFind()
  await reader.find.input.fill('どこにもない言葉')
  await expect(reader.find.panel).toHaveAttribute('data-state', 'empty')
  await reader.find.input.fill('瓜実顔')
  await reader.find.item('c001-0003').click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0003')
})

test('仅定位不打开解释。点原句再解释，清空与收起查找都保留解释', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('yume')
  await reader.openTapSettings()
  await expect(reader.settings.search('explain')).toHaveAttribute('aria-pressed', 'true')
  await reader.settings.search('locate').click()
  await reader.settings.close.click()
  await reader.openFind()
  await reader.find.input.fill('瓜実顔')
  const id = 'c001-0003'
  await reader.find.item(id).click()
  await expect(reader.sentence(id)).toHaveAttribute('data-located', 'true')
  await expect(reader.sentence(id)).toBeInViewport()
  await expect(reader.analysis).toBeHidden()
  expect(await app.heard()).toEqual([])
  await reader.seeDetails(id, 0)
  await expect(reader.analysis).toHaveAttribute('data-id', id)
  // 词格应横向并排。只检查词义文字会漏掉每行仅一个词、译文被推到屏幕外的问题。
  await expect.poll(() => shareLine(reader)).toBe(true)
  await expect(reader.translation).toBeInViewport({ ratio: 1 })
  // 原句在上，操作接在原文下面，分界线再下面才是解释
  await expect
    .poll(async () => {
      const [line, bar, sheet] = await Promise.all([reader.sentence(id).boundingBox(), reader.listenOnce.boundingBox(), reader.handle.boundingBox()])
      return !!line && !!bar && !!sheet && line.y >= 0 && line.y + line.height <= bar.y && bar.y + bar.height <= sheet.y + sheet.height
    })
    .toBe(true)
  await expect(reader.folio).toHaveText('8%')
  await reader.openFind()
  await reader.find.input.fill('瓜実顔')
  await reader.find.clear.click()
  await expect(reader.find.input).toHaveValue('')
  await reader.find.close.click()
  await expect(reader.find.panel).toBeHidden()
  await expect(reader.analysis).toHaveAttribute('data-id', id)
})

test('窄分屏阅读设置完整，键盘改字号后可以单独重置', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const reader = await app.openBook('yume')
  await reader.openSettings()
  const { panel, size, reset, close } = reader.settings
  await expect(panel).toBeInViewport({ ratio: 1 })
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await size.press('ArrowRight')
  await expect(size).toHaveValue('1')
  await reset.click()
  await expect(size).toHaveValue('0')
  await reader.settings.ruby.click()
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(close).toBeInViewport({ ratio: 1 })
  await close.click()
  await expect(reader.text).toHaveAttribute('data-ruby', 'off')
})

test('360 宽下保留原句，面板首屏能看到译文，选中的词滚一下就到', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const reader = await app.openBook('yume')
  await reader.seeDetails('c001-0003', 0)
  await expect(reader.translation).toBeVisible()
  await expect
    .poll(async () => {
      const [word, line, sheet, next] = await Promise.all([reader.cell('女').boundingBox(), reader.translation.boundingBox(), reader.handle.boundingBox(), reader.nextSentence.boundingBox()])
      return !!word && !!line && !!sheet && !!next && word.y > line.y && line.y >= sheet.y && line.y + line.height <= next.y
    })
    .toBe(true)
})

test('iPad 竖屏短书末句在下方露出，阅读第二句的进度仍是 67%', async ({ app, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const reader = await app.openBook('oz')
  await reader.tapTo('quiet')
  await reader.word('c001-0002', 0).click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
  await expect(reader.sentence('c001-0003')).toBeInViewport({ ratio: 1 })
  await expect(reader.folio).toHaveText('67%')
  await reader.back.click()
  await expect(app.shelf.openBook).toHaveAttribute('data-id', 'oz')
  await expect(app.shelf.openBook).not.toContainText(text('shelf', 'readAll'))
})

async function shareLine(reader: Reader) {
  const [first, second] = await Promise.all([reader.cells.nth(0).boundingBox(), reader.cells.nth(1).boundingBox()])
  return !!first && !!second && Math.abs(first.y - second.y) < 1 && second.x >= first.x + first.width - 1
}

test('手机和右栏都能看见 Their 的完整英语释义，many 也不截断', async ({ app, page, services }) => {
  await app.start()
  await app.shelf.menu('oz', 'Edit')
  await app.shelf.edit.explanation.click()
  await app.shelf.edit.explanationOption('en').click()
  await app.shelf.edit.save.click()
  await expect(app.shelf.edit.dialog).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('oz')
  await reader.tapTo('quiet')
  await reader.word('c001-0002', 0).click()
  await expect(reader.cell('Their')).toContainText('belonging to them')
  await expect(reader.cell('many')).toContainText('a large number of')
  // 长的释义自己占一行，换行写完，不压缩也不切掉
  expect(await reader.cells.evaluateAll((all) => all.every((cell) => [cell, ...cell.children].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline')))).toBe(true)
  await expect(reader.folio).toHaveText('67%')
  await page.setViewportSize({ width: 1024, height: 768 })
  // 换到右栏时整块会重新画一次
  await expect(reader.grip).toBeVisible()
  await expect(async () => reader.cell('Their').scrollIntoViewIfNeeded({ timeout: 1000 })).toPass()
  await expect(reader.cell('Their')).toBeInViewport({ ratio: 1 })
  await expect(reader.cell('Their')).toContainText('belonging to them')
  expect(await reader.analysis.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(services.chats).toHaveLength(0)
})

test('正文聚焦后 J 和 K 可以静默移句，回车解释。调整分栏不会翻页', async ({ app, page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  const reader = await app.openBook('yume')
  await reader.scroller.focus()
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await page.keyboard.press('k')
  await expect(reader.sentence('c001-0002')).toHaveAttribute('data-located', 'true')
  await expect(reader.analysis).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
  await expect(reader.grip).toHaveAttribute('aria-valuenow', '36')
  await reader.grip.press('ArrowLeft')
  await expect(reader.grip).toHaveAttribute('aria-valuenow', '39')
  for (const [key, limit] of [
    ['Home', 'aria-valuemin'],
    ['End', 'aria-valuemax'],
  ] as const) {
    await reader.grip.press(key)
    await expect(reader.grip).toHaveAttribute('aria-valuenow', `${await reader.grip.getAttribute(limit)}`)
  }
  await expect(reader.sentence('c001-0002')).toBeInViewport()
  expect(await app.heard()).toEqual([])
})

test('听原句在最前面，按下变成停止，收藏的是整句', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.openQuietly('c001-0003')
  await expect(reader.listenOnce).toHaveText(text('reader', 'playOriginal'))
  await reader.listenOnce.click()
  await expect(reader.listenOnce).toHaveAttribute('data-state', 'playing')
  await reader.listenOnce.click()
  await expect(reader.listenOnce).toHaveAttribute('data-state', 'paused')
  await reader.saveSentence.click()
  await app.start('/favorites')
  await app.favorites.kind('all').click()
  await expect(app.favorites.items.first()).toHaveAttribute('data-kind', 'sentence')
})

test('一次选了很多词，浮层在屏幕里，能一直往下看，原句的选区还在', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const reader = await app.openBook('yume')
  await reader.select('c001-0003', 0, 12)
  const { note, words, more } = reader.selection
  await expect(note).toBeInViewport({ ratio: 1 })
  expect(await words.count()).toBeGreaterThan(3)
  await expect(more).toBeVisible()
  const list = note.locator('ul').first()
  for (let n = 0; n < 9 && (await more.isVisible()); n++) {
    const before = await list.evaluate((el) => el.scrollTop)
    await more.click()
    // WebKit 平滑滚动中按钮仍可见，停稳后再决定是否继续，避免点到刚被移除的按钮。
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(before)
    await list.evaluate(async (el) => {
      let last = el.scrollTop
      let stable = 0
      while (stable < 3) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        stable = el.scrollTop === last ? stable + 1 : 0
        last = el.scrollTop
      }
    })
  }
  await expect(more).toBeHidden()
  await expect(words.last()).toBeInViewport({ ratio: 0.98 })
  await expect(reader.selection.ask).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => getSelection()?.isCollapsed)).toBe(false)
})

test('阅读设置分成四页，每种点按只写一句说明，样子随字号变', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reader = await app.openBook('yume')
  await reader.openSettings()
  await expect(reader.settings.tab('look')).toHaveAttribute('aria-pressed', 'true')
  await expect(reader.settings.action('actions')).toHaveCount(0)
  const tabs = reader.settings.tab('tap')
  await tabs.click({ trial: true })
  const top = await tabs.evaluate((el) => el.getBoundingClientRect().top)
  const panelHeight = await reader.settings.panel.evaluate((el) => el.clientHeight)
  await tabs.click()
  await expect(reader.settings.action('actions').getByRole('radio')).toBeChecked()
  expect(await tabs.evaluate((el) => el.getBoundingClientRect().top)).toBe(top)
  expect(await reader.settings.panel.evaluate((el) => el.clientHeight)).toBe(panelHeight)
  await expect(reader.settings.action('actions')).toContainText(text('reader', 'sentenceAction.actionsHint'))
  await reader.settings.action('explain').click()
  await expect(reader.settings.action('explain')).toContainText(text('reader', 'sentenceAction.explainHint'))
  await expect(reader.settings.action('actions')).not.toContainText(text('reader', 'sentenceAction.actionsHint'))
  await expect(reader.settings.panel).toBeInViewport({ ratio: 1 })
})

test('360x800 竖屏翻页展开临时播放条后点词看详解，保持版心高度、分页边界、页码与页边缘词位置', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const reader = await app.openBook('yume')
  await reader.turnBy('pages')
  await reader.tapTo('quiet')
  await reader.barToggle.click()
  await expect(reader.sound.bar).toBeVisible()
  await reader.turnTo('c001-0003')

  const snapshot = () =>
    reader.root.evaluate((root) => {
      const article = root.querySelector('article')
      const words = [...root.querySelectorAll<HTMLElement>('[data-word]')].flatMap((el) => {
        const rect = el.getClientRects()[0]
        if (!rect || rect.right <= 1 || rect.left >= innerWidth - 1) return []
        const sid = el.closest<HTMLElement>('[data-sentence]')?.dataset.id ?? ''
        return [{ key: `${sid}/${el.dataset.id}`, sid, n: Number(el.dataset.id), left: Math.round(rect.left), top: Math.round(rect.top), bottom: Math.round(rect.bottom) }]
      })
      return {
        height: Math.round(article?.getBoundingClientRect().height ?? 0),
        keys: words.map((w) => w.key),
        first: words[0] ?? null,
        last: words.at(-1) ?? null,
      }
    })

  const folioBefore = (await reader.folio.textContent()) ?? ''
  const before = await snapshot()
  expect(before.height).toBe(578)
  expect(before.keys.length).toBeGreaterThan(10)

  // 点 c001-0003 首词打开详解：版心高度仍为 578，当前页词集合与分页边界不变
  await reader.word('c001-0003', 0).click()
  await reader.startsAtTop('c001-0003')
  await expect(reader.sound.bar).toBeHidden()
  const opened = await snapshot()
  expect(opened.height).toBe(578)
  expect(opened.keys).toEqual(before.keys)

  // 关闭详解：临时播放条恢复，页码、分页内容和首末词位置完全复原
  await reader.close.click()
  await expect(reader.analysis).toBeHidden()
  await expect(reader.sound.bar).toBeVisible()
  await expect(reader.folio).toHaveText(folioBefore)
  const after = await snapshot()
  expect(after.height).toBe(578)
  expect(after.keys).toEqual(before.keys)
  expect(after.first).toEqual(before.first)
  expect(after.last).toEqual(before.last)

  // 再点本页边缘最后一个词看详解：仍保持 578 高度和分页边界，且页边缘词不被面板遮挡
  if (!before.last) throw new Error('未找到页末词')
  await reader.word(before.last.sid, before.last.n).click()
  await reader.startsAtTop(before.last.sid)
  const edgeOpen = await snapshot()
  expect(edgeOpen.height).toBe(578)
  expect(edgeOpen.keys).toEqual(before.keys)
  const edgeWord = await reader.word(before.last.sid, before.last.n).evaluate((el) => {
    const sheet = el.closest('[data-reader-stage]')?.querySelector('[data-analysis-sheet]')?.getBoundingClientRect()
    const head = el.closest('[data-reader-stage]')?.querySelector('[data-reader-header]')?.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    return { top: rect.top, bottom: rect.bottom, headBottom: head?.bottom ?? 0, sheetTop: sheet?.top ?? 0 }
  })
  expect(edgeWord.top).toBeGreaterThanOrEqual(edgeWord.headBottom - 2)
  expect(edgeWord.bottom).toBeLessThanOrEqual(edgeWord.sheetTop)

  await reader.close.click()
  await expect(reader.folio).toHaveText(folioBefore)
  expect(await snapshot()).toEqual(before)
})

for (const mode of ['scroll', 'pages'] as const) {
  test(`听书定位后暂停，时间、句子和实际发声位置一起保留（${mode}）`, async ({ app, page }) => {
    const reader = await app.openBook('yume')
    await reader.turnBy(mode)
    await reader.toggleSound()
    const { rail, toggle, clock } = reader.sound
    for (const n of [3, 22]) {
      await rail.locator('i').nth(n).click()
      await expect(rail).toHaveAttribute('aria-valuenow', String(n + 1))
      const start = Number((await app.heard()).at(-1)?.split(' ')[1])
      await page.waitForTimeout(380)
      await toggle.click()
      const time = await clock.textContent()
      if (n === 22) {
        await reader.showHeader()
        await reader.openSettings()
        await reader.settings.ruby.click()
        await expect(reader.text).toHaveAttribute('data-ruby', 'off')
        await reader.settings.close.click()
      }
      await page.waitForTimeout(420)
      await expect(clock).toHaveText(time ?? '')
      await expect(rail).toHaveAttribute('aria-valuenow', String(n + 1))
      const calls = (await app.heard()).length
      await toggle.click()
      await expect.poll(async () => (await app.heard()).length).toBeGreaterThan(calls)
      const resumed = Number((await app.heard()).at(-1)?.split(' ')[1])
      expect(resumed).toBeGreaterThan(start)
      await expect(rail).toHaveAttribute('aria-valuenow', String(n + 1))
    }
  })
}
