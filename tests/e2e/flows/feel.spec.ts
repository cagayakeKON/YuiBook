import type { Locator } from '@playwright/test'
import { expect, test, text } from '../test.ts'

/** 手感：返回、撤销、跟手、停在原处。两种尺寸都测 */
// 分在后面几栏里的字，Playwright 的 boundingBox 会给错位置，所以问页面自己
const box = (l: Locator) =>
  l.evaluate((e) => {
    const { x, y, width, height } = e.getBoundingClientRect()
    return { x, y, width, height }
  })

test.describe('按返回', () => {
  test('先关最上面的一层，都关了才离开', async ({ app, page }) => {
    await app.start()
    await app.shelf.read.click()
    const { reader } = app
    await expect(reader.root).toHaveAttribute('data-state', 'ready')
    await reader.openQuietly('c001-0001')
    await reader.openSettings()
    await expect(reader.settings.panel).toBeVisible()

    await page.goBack()
    await expect(reader.settings.panel).toBeHidden()
    await expect(reader.analysis).toBeVisible()
    await page.goBack()
    await expect(reader.analysis).toBeHidden()
    await expect(reader.root).toBeVisible()
    await page.goBack()
    await expect(app.shelf.root).toBeVisible()
  })
  test('用按钮关掉的不用再按一次返回；关掉窗口也还在原来的画面', async ({ app, page }) => {
    await app.start()
    await app.openImport.click()
    await expect(app.importing.dialog).toBeVisible()
    await page.goBack()
    await expect(app.importing.dialog).toBeHidden()
    await expect(app.shelf.root).toBeVisible()

    await app.shelf.read.click()
    await app.reader.openQuietly('c001-0001')
    await app.reader.close.click()
    await expect(app.reader.analysis).toBeHidden()
    await page.goBack()
    await expect(app.shelf.root).toBeVisible()
  })
})

test('连着移除两本书，一步步都能撤销', async ({ app, page }) => {
  await app.start()
  await app.shelf.menu('oz', 'Remove')
  await expect(app.shelf.book('oz')).toHaveCount(0)
  await app.shelf.menu('neko', 'Remove')
  await expect(app.shelf.book('neko')).toHaveCount(0)
  await app.undo.click()
  await expect(app.shelf.book('neko')).toBeVisible()
  await expect(app.shelf.book('oz')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(app.shelf.book('oz')).toBeVisible()
})

test('读到最后一句，回到书架就写着读完了', async ({ app, page }) => {
  await app.start()
  await app.shelf.read.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  // 一直往后翻，翻到看得见最后一句
  await expect(async () => {
    await page.keyboard.press('PageDown')
    await expect(app.reader.sentence('c001-0038')).toBeInViewport({ ratio: 1, timeout: 200 })
  }).toPass()
  await page.keyboard.press('PageDown')
  await app.reader.showHeader()
  await app.reader.back.click()
  await expect(app.shelf.openBook).toContainText(text('shelf', 'readAll'))
})

test('翻页跟着手指走；划得不够就回到原来那一页', async ({ app }) => {
  const reader = await app.openBook('yume')
  if ((await reader.root.getAttribute('data-layout')) === 'scroll') {
    await reader.turnBy('pages')
    await reader.nextPage.click()
  }
  const word = reader.word('c001-0001', 0)
  await expect(word).toBeInViewport()
  const before = (await box(word)).x
  await reader.swipe('left', { by: 60, release: false })
  await expect.poll(async () => Math.round((await box(word)).x - before)).toBe(-60)
  await reader.swipe('left', { by: 6 })
  await expect.poll(async () => Math.round((await box(word)).x - before)).toBe(0)
})

test('PageDown 往后翻，PageUp 翻回来', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  await expect(reader.plate).toBeInViewport()
  await page.keyboard.press('PageDown')
  await page.keyboard.press('PageDown')
  await expect(reader.plate).not.toBeInViewport()
  await page.keyboard.press('PageUp')
  await page.keyboard.press('PageUp')
  await expect(reader.plate).toBeInViewport()
})

for (const mode of ['pages', 'scroll'] as const) {
  test(`按键翻页直接到位，开启动画也没有中间帧（${mode === 'pages' ? '分页' : '滚动'}）`, async ({ app, page }) => {
    const reader = await app.openBook('yume')
    if (((await reader.root.getAttribute('data-layout')) === 'scroll') !== (mode === 'scroll')) await reader.turnBy(mode)
    await expect(reader.root).toHaveAttribute('data-state', 'ready')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    // 在同一次按键里量实际位置。等到下一次 Playwright 调用，短动画可能已经播完了。
    for (const [key, delta] of [
      ['PageDown', 1],
      ['PageUp', -1],
      ['ArrowRight', 1],
      ['ArrowLeft', -1],
    ] as const) {
      const distances = await reader.scroller.evaluate(
        async (track, { key, mode }) => {
          const position = () => (mode === 'pages' ? -track.getBoundingClientRect().left : track.scrollTop)
          const by = mode === 'pages' ? innerWidth : innerHeight * 0.8
          const start = position()
          track.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
          const first = position()
          await new Promise(requestAnimationFrame)
          return [(first - start) / by, (position() - start) / by]
        },
        { key, mode },
      )
      for (const distance of distances) expect(distance, key).toBeCloseTo(delta, 2)
    }
  })
}

test('按键直接翻页后，屏幕按钮和手指滑动仍有过渡', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  if ((await reader.root.getAttribute('data-layout')) === 'scroll') await reader.turnBy('pages')
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const { x, width } = await box(reader.scroller)
  const slides = await reader.scroller.evaluateHandle((track) => {
    const seen = { count: 0 }
    track.addEventListener('transitionrun', (e) => {
      if (e.target === track && e instanceof TransitionEvent && e.propertyName === 'transform') seen.count++
    })
    return seen
  })
  await page.keyboard.press('PageDown')
  await expect.poll(async () => (await box(reader.scroller)).x).toBeCloseTo(x - width, 0)
  expect(await slides.evaluate((s) => s.count)).toBe(0)
  await reader.previousPage.click()
  await expect.poll(async () => (await box(reader.scroller)).x).toBeCloseTo(x, 0)
  expect(await slides.evaluate((s) => s.count)).toBe(1)
  await reader.swipe('left', { by: width * 0.3 })
  await expect.poll(async () => (await box(reader.scroller)).x).toBeCloseTo(x - width, 0)
  expect(await slides.evaluate((s) => s.count)).toBe(2)
})

test('横屏点右边那一页的句子，解析也在右侧，点的词看得见；关掉就回到原处', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  if ((await reader.root.getAttribute('data-layout')) === 'scroll') return
  await page.keyboard.press('ArrowRight')
  const { width } = page.viewportSize() ?? { width: 0 }
  const id = await reader.onRight()
  const at = await box(reader.word(id, 0))
  const before = at.x
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await expect(reader.actions).toBeInViewport({ ratio: 1 })
  await reader.explainAction.click()
  await expect(reader.analysis).toHaveAttribute('data-id', id)
  const panel = await box(reader.analysis)
  expect(panel.x + panel.width).toBeGreaterThan(width - 40)
  await expect.poll(async () => (await box(reader.word(id, 0))).x).toBeLessThan(panel.x)
  expect((await box(reader.word(id, 0))).x).toBeGreaterThan(0)
  await reader.close.click()
  await expect.poll(async () => Math.abs((await box(reader.word(id, 0))).x - before)).toBeLessThan(2)
})

test('横屏翻页时把解析拖窄、拖宽，后面几页的字都不会从它右边露出来', async ({ app }) => {
  const reader = await app.openBook('yume')
  if ((await reader.root.getAttribute('data-layout')) === 'scroll') return
  await reader.openQuietly('c001-0003')
  // 正好一半宽时，那里是下一页的页边，本来就没有字。拖到比一半宽，再一直收到快最窄，都看一遍
  for (const [key, times] of [
    ['ArrowLeft', 6],
    ['ArrowRight', 8],
  ] as const) {
    for (let n = 0; n < times; n++) {
      const { width } = await box(reader.analysis)
      await reader.grip.press(key)
      await expect.poll(async () => (await box(reader.analysis)).width).not.toBe(width)
      expect(await reader.besideAnalysis()).toEqual([])
    }
  }
})

test('点开一句时画面自己对位置，书眉保持可操作', async ({ app, page }) => {
  const reader = await app.openBook('yume')
  await reader.turnBy('scroll')
  await reader.tapTo('quiet')
  await reader.word('c001-0009', 0).click()
  await expect(reader.analysis).toBeVisible()
  // 收起来是滚动之后才发生的，等画面停稳再看
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)))
  await expect(reader.back).toBeInViewport({ ratio: 1 })
})

test('触屏上空的书架，写着能点它导入', async ({ app }) => {
  await app.start()
  for (const id of ['yume', 'rasho', 'ginga', 'neko', 'oz', 'alice']) {
    await app.shelf.menu(id, 'Remove')
    await expect(app.shelf.book(id)).toHaveCount(0)
  }
  // 只算看得见的字
  await expect(app.shelf.dropZone).toHaveText(text('shelf', 'importOne'), { useInnerText: true })
})

test('书架上只找到一本时，封面不变大', async ({ app }) => {
  await app.start()
  await app.shelf.cover('rasho').scrollIntoViewIfNeeded()
  const before = (await box(app.shelf.cover('rasho'))).width
  await app.shelf.find('羅生門')
  await expect(app.shelf.book('oz')).toHaveCount(0)
  expect(Math.abs((await box(app.shelf.cover('rasho'))).width - before)).toBeLessThan(2)
})

test('收藏里找不到时，旁边不留着上一个词', async ({ app }) => {
  await app.start('/favorites')
  if ((app.page.viewportSize()?.width ?? 0) >= 740) await app.favorites.open('瓜実顔')
  await app.favorites.find('どこにもない言葉')
  await expect(app.favorites.none).toBeVisible()
  await expect(app.favorites.detail.root).toHaveCount(0)
})

test.describe('声音', () => {
  test('从声音面板打开别的窗口，面板先收起来', async ({ app }) => {
    const reader = await app.openBook('rasho')
    await reader.openSound()
    await reader.sound.upload.click()
    await expect(app.recording.dialog).toBeVisible()
    await expect(reader.sound.panel).toBeHidden()
  })
  test('要改这一句时，声音先停下', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.turnTo('c001-0002')
    await reader.tapTo('once')
    await reader.word('c001-0002', 0).click()
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await reader.menu('Edit')
    await expect(reader.edit.dialog).toBeVisible()
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    await reader.edit.cancel.click()
  })
  test('逐句校对：第一句也能调，最早到录音的开头', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.openAudioSettings()
    await reader.sound.correct.click()
    if ((app.page.viewportSize()?.width ?? 0) < 600) {
      const info = reader.correction.info
      await expect(info).toContainText('夢十夜')
      await info.click()
      const details = info.locator('..')
      await expect(details).toContainText('こんな夢を見た。')
      await expect(details).toContainText('梦')
      await info.click()
    }
    const line = reader.correction.line('c001-0001')
    await reader.correction.later('c001-0001').click()
    await expect(line).toContainText('0:00.6')
    for (let n = 0; n < 4; n++) await reader.correction.earlier('c001-0001').click()
    await expect(line).toContainText('0:00.0')
  })
})

test('长按书打开菜单，松手不会点进去，滚动时不会弹出来', async ({ app }) => {
  await app.start()
  const cover = app.shelf.cover('rasho')
  await app.shelf.hold(cover, { moved: 40 })
  await expect(app.shelf.menuItem('Edit')).toBeHidden()
  await app.shelf.hold(cover)
  await expect(app.shelf.menuItem('Edit')).toBeVisible()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.menuItem('Edit').click()
  await expect(app.shelf.edit.dialog).toBeVisible()
})

test('手机的菜单面板跟着手指：没拉够弹回原处，拉够了就关', async ({ app, page }, info) => {
  test.skip(info.project.name !== 'phone', '只有手机的菜单从下沿升起')
  await app.start()
  await app.shelf.expand.click()
  await app.shelf.openMenu('rasho')
  const sheet = app.shelf.bookSheet
  await expect(sheet).toBeVisible()
  const top = async () => Math.round((await box(sheet)).y)
  const rest = await top()
  const { x, width } = await box(sheet)
  const pull = async (far: number) => {
    await page.mouse.move(x + width / 2, rest + 12)
    await page.mouse.down()
    await page.mouse.move(x + width / 2, rest + 12 + far, { steps: 5 })
    expect(await top()).toBe(rest + far)
    // 慢慢拉，只看拉了多远
    await page.waitForTimeout(250)
    await page.mouse.up()
  }
  await pull(50)
  await expect.poll(top).toBe(rest)
  await pull(120)
  await expect(sheet).toBeHidden()
  await expect(app.shelf.collapse).toBeVisible()
})

test('长按单词松手后菜单仍可操作，轻点外部关闭', async ({ app, page }) => {
  await app.start('/favorites')
  const word = app.favorites.item('瓜実顔')
  await app.favorites.hold(word, { moved: 40 })
  await expect(app.favorites.menuItem('Copy')).toBeHidden()
  await app.favorites.hold(word)
  await expect(app.favorites.menuItem('Copy')).toBeVisible()
  await page.touchscreen.tap(5, 5)
  await expect(app.favorites.menuItem('Copy')).toBeHidden()
  await word.click({ button: 'right' })
  await expect(app.favorites.menuItem('Copy')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(app.favorites.menuItem('Copy')).toBeHidden()
  await app.favorites.hold(word)
  await app.favorites.menuItem('Details').tap()
  await expect(app.favorites.detail.root).toBeVisible()
})
