import { GOOD } from '../../fakes/services.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

/** 后台播放：离开一本书以后声音还在不在，书架上的播放按钮做什么 */

/** 进书开着后台播放，再连着听起来 */
async function listenInBackground(app: App, id = 'yume') {
  const reader = await app.openBook(id)
  await reader.playInBackground()
  await reader.toggleSound()
  await expect(reader.root).toHaveAttribute('data-playback', 'playing')
  return reader
}
const plays = async (app: App) => (await app.heard()).length

test.describe('关着后台播放', () => {
  test('离开书就停下，进度记住，书架上没有播放条', async ({ app, page }) => {
    const reader = await app.openBook('yume')
    await reader.toggleSound()
    await reader.sound.next.click()
    await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.mini.bar).toBeHidden()
    const before = await plays(app)
    await page.waitForTimeout(1500)
    expect(await plays(app)).toBe(before)
    await expect(app.mini.bar).toBeHidden()
    // 再进来停在听到的那一句，不会自己响
    await app.shelf.read.click()
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    await expect(reader.sentence('c001-0002')).toBeInViewport()
    expect(await plays(app)).toBe(before)
  })
  test('书架上点播放就进书，从上次的地方念一次；不打开解释和设置，后退、前进、刷新都不会再念', async ({ app, page, services }) => {
    services.pace = 0.4
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    const reader = await app.openBook('rasho')
    await reader.toggleSound()
    await app.speech.ai.click()
    await expect.poll(() => plays(app)).toBe(1)
    await reader.sound.next.click()
    await reader.sound.next.click()
    await expect(reader.sentence('c001-0003')).toHaveAttribute('data-on', 'true')
    await reader.back.click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'rasho')
    const before = await plays(app)

    // 手抖点了两下，也只进去一次、念一次
    await app.shelf.playPreview.dblclick()
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await expect(reader.sentence('c001-0003')).toHaveAttribute('data-on', 'true')
    await expect.poll(async () => (await app.heard()).slice(before)).toHaveLength(1)
    await expect(reader.analysis).toBeHidden()
    await expect(reader.sound.panel).toBeHidden()

    await page.goBack()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.mini.bar).toBeHidden()
    const after = await plays(app)
    await page.goForward()
    await expect(reader.root).toBeVisible()
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    expect(await plays(app)).toBe(after)
    await page.reload()
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    expect(await plays(app)).toBe(0)
  })
  test('没有读过的书，从正文第一句开始念', async ({ app, services }) => {
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    await app.shelf.cover('oz').scrollIntoViewIfNeeded()
    const reader = await app.openBook('oz')
    await reader.back.click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'oz')
    await app.shelf.playPreview.click()
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await expect(reader.spoken).toHaveAttribute('data-on', 'true')
    await app.speech.ai.click()
    await expect.poll(() => plays(app)).toBeGreaterThan(0)
    expect(services.count.said).toBeGreaterThan(0)
  })
  test('AI 朗读断网后在提示消失前离开书或换书，过时继续提示立即失效，书架不会播放或出现小播放条', async ({ app, page, services }) => {
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    const reader = await app.openBook('rasho')
    services.down = true
    await reader.toggleSound()
    await app.speech.ai.click()
    await expect(app.toast).toContainText(text('player', 'speech.stuck', { why: text('player', 'speech.why.offline') }))
    await expect(app.undo).toBeVisible()
    expect(await app.heard()).toEqual([])

    // 在提示消失前离开阅读页回到书架：提示立即收起且书架上无播放条、无朗读
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.undo).toBeHidden()
    await expect(app.mini.bar).toHaveCount(0)
    await page.waitForTimeout(1200)
    expect(await app.heard()).toEqual([])
    await expect(app.mini.bar).toHaveCount(0)

    // 正常留在书里恢复网络后可以重试，暂停和离开后再次保持安静
    await app.shelf.read.click()
    await expect(reader.root).toHaveAttribute('data-id', 'rasho')
    await reader.toggleSound()
    await expect(app.undo).toBeVisible()
    services.down = false
    await app.undo.click()
    await expect.poll(async () => (await app.heard()).filter((x) => x.startsWith('AI')).length).toBeGreaterThan(0)
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.mini.bar).toHaveCount(0)
    const afterLeave = await plays(app)
    await page.waitForTimeout(1200)
    expect(await plays(app)).toBe(afterLeave)
  })
})

test.describe('开着后台播放', () => {
  test('离开书声音不断，播放条马上出来，在每个画面都在；暂停也不收起', async ({ app }) => {
    const reader = await listenInBackground(app)
    const before = await plays(app)
    await reader.back.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await expect(app.mini.bar).toHaveAttribute('data-id', /^yume\//)
    expect(await plays(app)).toBe(before)
    // 摊开的那本书和它的按钮在不在眼前，都一样
    await app.shelf.root.evaluate((el) => {
      for (let e: Element | null = el; e; e = e.parentElement) e.scrollTop = 9999
    })
    await expect(app.mini.bar).toBeVisible()
    await app.mini.toggle.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    for (const [go, there] of [
      [app.nav.favorites, app.favorites.root],
      [app.nav.lookup, app.lookup.root],
      [app.nav.shelf, app.shelf.root],
    ] as const) {
      await go.click()
      await expect(there).toBeVisible()
      await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    }
  })
  test('从播放条回到书里，接着听，不从头来，也不打开解释；关掉以后不会自己回来，开关还记得', async ({ app }) => {
    const reader = await listenInBackground(app)
    await reader.back.click()
    await expect(app.mini.bar).toBeVisible()
    const before = await plays(app)
    await app.mini.open.click()
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await expect(reader.analysis).toBeHidden()
    expect(await plays(app)).toBe(before)

    await reader.back.click()
    await app.mini.close.click()
    await expect(app.mini.bar).toBeHidden()
    await app.reopen()
    await expect(app.mini.bar).toBeHidden()
    expect(await plays(app)).toBe(0)
    // 只记开没开：书架上点播放就地响起来
    await app.shelf.playPreview.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await expect(app.shelf.root).toBeVisible()
    // 正在念的这本，同一个按钮是暂停
    await app.shelf.playPreview.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
  })
  test('书念完了，播放条自己收起来', async ({ app, services }) => {
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    services.pace = 0.04
    const reader = await app.openBook('oz')
    await reader.playInBackground()
    await reader.back.click()
    await app.shelf.menu('oz', 'Finish')
    await app.shelf.playPreview.click()
    await app.speech.ai.click()
    await expect(app.mini.bar).toBeVisible()
    await expect(app.mini.bar).toBeHidden({ timeout: 15_000 })
  })
  test('只听一句，离开以后没有播放条', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.playInBackground()
    await reader.seeDetails('c001-0001')
    await reader.listenOnce.click()
    await reader.close.click()
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.mini.bar).toBeHidden()
  })
  test('打开另一本书，原来那本停下，出来时不会冒充新的这本', async ({ app }) => {
    const reader = await listenInBackground(app)
    await reader.back.click()
    await expect(app.mini.bar).toBeVisible()
    await app.shelf.cover('rasho').click()
    await expect(reader.root).toHaveAttribute('data-id', 'rasho')
    await expect(reader.root).toHaveAttribute('data-playback', 'paused')
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await expect(app.mini.bar).toBeHidden()
  })
  test('暂停的后台小播放条在平板、桌面和手机下都不压住收藏多选操作按钮', async ({ app, page }) => {
    const reader = await listenInBackground(app)
    await reader.back.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await app.mini.toggle.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    await app.nav.favorites.click()
    await app.favorites.menu('Select')
    await app.favorites.items.first().click()

    const sizes: readonly [number, number][] =
      (page.viewportSize()?.width ?? 0) < 600
        ? [
            [360, 800],
            [390, 844],
          ]
        : [
            [820, 1180],
            [1180, 820],
            [1440, 820],
          ]
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await expect(app.mini.bar).toBeVisible()
        const mini = await app.mini.bar.boundingBox()
        const buttons = await Promise.all([app.favorites.pick.tag.boundingBox(), app.favorites.pick.copy.boundingBox(), app.favorites.pick.remove.boundingBox()])
        if (!mini || buttons.some((b) => !b)) throw new Error(`缺少按钮边界 ${width}x${height}`)
        // 保持原有播放器尺寸，不改样式
        expect(Math.round(mini.height)).toBe(width < 600 ? 64 : 72)
        for (const b of buttons) {
          if (!b) throw new Error(`缺少按钮边界 ${width}x${height}`)
          expect(b.y + b.height).toBeLessThanOrEqual(mini.y - 1)
        }
      }
    }
  })
})
