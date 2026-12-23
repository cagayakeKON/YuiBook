import type { Reader } from '../pages/reader.ts'
import { expect, test, text } from '../test.ts'

test.describe('点一句，看解释', () => {
  test('打开示例书，点一次就看到解释，同时读这一句', async ({ app }) => {
    await app.start()
    await app.shelf.read.click()
    await expect(app.reader.root).toHaveAttribute('data-id', 'yume')

    await app.reader.word('c001-0001', 1).click()

    await expect(app.reader.analysis).toHaveAttribute('data-id', 'c001-0001')
    await expect(app.reader.translation).not.toBeEmpty()
    expect((await app.heard()).at(-1)).toMatch(/^录音 0/)
  })
  test('收起解释以后，正文还在原来的地方', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.word('c001-0002', 0).click()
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
  test.describe('开着动画', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })
    test('滑到解释的途中字体才装好，也会滑到底，不被播放条盖住', async ({ app, page }) => {
      const reader = await app.openBook('yume')
      await page.evaluate(() => document.fonts.ready)
      // 字体什么时候到说不准，所以一开始滑就告诉画面“装好了”，正好打在途中
      await reader.fontsArriveWhileScrolling()

      await reader.turnTo('c001-0015')
      await reader.word('c001-0015', 0).click()

      await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0015')
      // 横屏时解释在右边，和播放条不在一处
      if ((await reader.root.getAttribute('data-layout')) !== 'scroll') return
      const covered = async () => {
        const [box, bar] = [await reader.analysis.boundingBox(), await reader.sound.bar.boundingBox()]
        return box && bar ? Math.round(box.y + box.height - bar.y) : Number.NaN
      }
      await expect.poll(covered).toBeLessThanOrEqual(0)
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
  test('选几个词，看到这几个词的意思，可以拿去查', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.select('c001-0003', 0, 2)
    await expect(reader.selection.note).toBeVisible()
    await expect(reader.selection.words.first()).toBeVisible()
    expect(await app.heard()).toEqual([])

    await reader.selection.ask.click()
    await expect(app.lookup.sheet).toBeVisible()
    // 书里没有这个词组，AI 又还没有接上
    await expect(app.lookup.error).toContainText('女は長い')
  })
  test('正在播放时也能选', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.sound.toggle.click()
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
    await reader.find.open.click()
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
    await reader.word('c001-0001', 0).click()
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
    await reader.word('c001-0002', 0).click()
    await reader.menu('Note')
    await expect(reader.note).toBeFocused()
    await reader.note.fill('这里记一下')

    await app.reopen()

    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-noted', 'true')
    await reader.word('c001-0002', 0).click()
    await expect(reader.note).toHaveValue('这里记一下')
  })
})

test.describe('改原文', () => {
  test('和下一句合并，再撤销', async ({ app }) => {
    const reader = await app.openBook('rasho')
    const second = (await reader.sentence('c001-0002').textContent()) ?? ''
    await reader.word('c001-0001', 0).click()
    await reader.menu('Merge')
    await expect(app.toast).toContainText(text('reader', 'merged'))
    await expect(reader.sentence('c001-0002')).toHaveCount(0)

    await app.undo.click()

    await expect(reader.sentence('c001-0002')).toHaveText(second)
  })
  test('删掉一句，再撤销', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.word('c001-0002', 0).click()
    await reader.menu('Delete')
    await expect(reader.sentence('c001-0002')).toHaveCount(0)
    await expect(reader.analysis).toBeHidden()
    await app.undo.click()
    await expect(reader.sentence('c001-0002')).toBeVisible()
  })
  test('改译文，马上看得到；原文清空就不让保存', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.word('c001-0001', 0).click()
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
  await reader.word('c001-0001', 0).click()
  await reader.menu('Edit')
  await reader.edit.text.fill('ある日の暮方の事である。\nひどい雨が降っていた。')
  await reader.edit.save.click()
  await expect(reader.edit.dialog).toBeHidden()
  await expect(reader.text).toContainText('ひどい雨が降っていた。')
  await expect(reader.sentence('c001-0002')).toHaveText(next)

  await app.undo.click()
  await expect(reader.text).not.toContainText('ひどい雨が降っていた。')
})

test.describe('听', () => {
  test('按播放就一句句往下读，正在读的那句标出来；离开以后播放条还在', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.sound.toggle.click()
    await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
    await reader.sound.next.click()
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')

    await reader.back.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await app.mini.toggle.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    await app.mini.close.click()
    await expect(app.mini.bar).toBeHidden()
  })
  test('录音读完一句，自动到下一句', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.sound.toggle.click()
    await expect(reader.sentence('c001-0001')).toHaveAttribute('data-on', 'true')
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  })
  test('没有录音的书，用系统的声音读', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.sound.toggle.click()
    await expect.poll(app.heard).toContain('朗读 ある日の暮方の事である。')
  })
  test('逐句校对：调过的时间能一次还原，还能撤销', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.sound.open.click()
    await reader.sound.correct.click()
    await expect(reader.correction.root).toBeVisible()
    const line = reader.correction.line('c001-0002')
    const before = (await line.textContent()) ?? ''
    await reader.correction.later('c001-0002').click()
    await expect(line).not.toHaveText(before)
    await reader.correction.reset.click()
    await expect(line).toHaveText(before)
    await app.undo.click()
    await expect(line).not.toHaveText(before)
    await reader.correction.back.click()
    await expect(reader.correction.root).toBeHidden()
  })
})

test.describe('怎么看着舒服', () => {
  test('字号、字体、假名和深色，关掉再打开还是这样', async ({ app }) => {
    const reader = await app.openBook('yume')
    const size = () => reader.text.evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize))
    const old = await size()
    await reader.settings.open.click()
    await reader.settings.larger.click()
    await reader.settings.face('sans').click()
    await reader.settings.ruby.click()
    await reader.settings.paper('dark').click()

    const check = async () => {
      expect(await size()).toBe(old + 2)
      await expect(reader.text).toHaveAttribute('data-ruby', 'off')
      expect(await reader.page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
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
  test('翻页时，浏览器想看后面的字，也不会把整个画面推歪', async ({ app }) => {
    const reader = await app.openBook('yume')
    if ((await reader.root.getAttribute('data-layout')) === 'scroll') await reader.turnBy('pages')
    await reader.root.evaluate((root) => {
      for (const e of root.querySelectorAll('[data-sentence]')) e.scrollIntoView({ inline: 'center' })
    })
    expect(await reader.root.evaluate((root) => [root.scrollLeft, root.scrollTop, Math.round(root.getBoundingClientRect().left)])).toEqual([0, 0, 0])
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
    // 横屏时原句还在左边，竖屏时原句的位置就是解析
    if (to === 'scroll') expect(Math.abs((await reader.topOf(id, 0)) - before)).toBeLessThan(3)
    else await expect(reader.analysis).toBeInViewport({ ratio: 0.99 })

    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
    expect(Math.abs((await reader.topOf(id, 0)) - before)).toBeLessThan(3)
  })
  test('竖屏翻页时点开一句，再划一下就收起来翻到下一页', async ({ app }) => {
    const reader = await app.openBook('yume')
    if ((await other(reader)) === 'scroll') return
    await reader.turnBy('pages')
    await reader.nextPage.click()
    await reader.openQuietly('c001-0002')
    await expect(reader.analysis).toBeInViewport()

    await reader.swipe('left')

    await expect(reader.analysis).toBeHidden()
    await expect(reader.folio).toHaveText(/^3 \//)
    await expect(reader.sentence('c001-0002')).not.toBeInViewport()
  })
})

test('在书里找：找不到时说明，换个词就找到', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.find.open.click()
  await reader.find.input.fill('どこにもない言葉')
  await expect(reader.find.panel).toHaveAttribute('data-state', 'empty')
  await reader.find.input.fill('瓜実顔')
  await reader.find.item('c001-0003').click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0003')
})
