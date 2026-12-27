import { ids } from '@yuibook/web/src/testids.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'

/** 合上书回到书架：书架是原来的那一个，停在原处，刚才放过的入场动画不再放一遍 */
test.use({ contextOptions: { reducedMotion: 'no-preference' } })

/** 正在放的入场动画，按名字。过场自己的不算 */
const entrances = (app: App) =>
  app.shelf.root.evaluate((root) =>
    root
      .getAnimations({ subtree: true })
      .filter((a) => a instanceof CSSAnimation && a.playState === 'running' && a.effect?.getComputedTiming().iterations === 1)
      .map((a) => (a as CSSAnimation).animationName),
  )
/** 过场收拾干净了：没有剩下的封面、标记，两个画面都点得到 */
const settled = (app: App) =>
  expect
    .poll(() =>
      app.page.evaluate(() => ({ passing: document.documentElement.matches('[data-passage], [data-opening]'), ghosts: document.querySelectorAll('[data-passage-ghost]').length, sheet: document.querySelectorAll('[data-passage-sheet][data-passing]').length, closed: document.querySelectorAll('[data-closed]').length })),
    )
    .toEqual({ passing: false, ghosts: 0, sheet: 0, closed: 0 })
const scroller = (app: App) => app.shelf.root.evaluate((e) => (e.closest('main') ?? e).scrollTop)

test('iPad 点书脊只移动两张旧画，连点可打断，封面和整排书脊不闪回', async ({ app, page }, info) => {
  test.skip(info.project.name !== 'ipad', '平板书架')
  await app.start()
  const shelf = app.shelf
  await expect(shelf.openBook).toHaveAttribute('data-id', 'yume')
  await expect.poll(() => entrances(app)).toEqual([])
  const positions = () =>
    shelf.art.or(page.getByTestId(ids.shelf.spine)).evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height, Number(getComputedStyle(el).opacity)]
      }),
    )
  const before = await positions()
  // 暂停在过场中间，慢机器也能检查第一帧和最后一帧之间的状态。
  const monitor = await page.evaluateHandle(() => {
    const starts: string[] = []
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (update) => {
      starts.push('snapshot')
      return start(update)
    }
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const move = animate.apply(this, args)
      if (this.hasAttribute('data-previous-face')) {
        move.pause()
        move.currentTime = Number(move.effect?.getTiming().duration) / 2
      }
      return move
    }
    return starts
  })
  for (const id of ['ginga', 'yume', 'oz']) {
    await shelf.spine(id).tap()
    await expect(shelf.openBook).toHaveAttribute('data-id', id)
    expect(await positions()).toEqual(before)
    expect(await entrances(app)).toEqual([])
    const state = await shelf.root.evaluate((root) => {
      const moving = [...root.querySelectorAll<HTMLElement>('[data-previous-face]')]
      return {
        faces: moving.map((el) => el.dataset.previousFace),
        covered: moving.every((el) => {
          const base = el.previousElementSibling
          return base && getComputedStyle(base).opacity === '1' && getComputedStyle(el).transform !== 'none' && el.getAnimations()[0]?.playState === 'paused'
        }),
        colors: document.documentElement.getAnimations().filter((a) => a instanceof CSSTransition && a.transitionProperty.startsWith('--')).length,
      }
    })
    expect(state).toEqual({ faces: ['cover', 'spine'], covered: true, colors: 0 })
  }
  expect(await monitor.jsonValue()).toEqual([])
  await shelf.root.evaluate((el) => {
    for (const layer of el.querySelectorAll('[data-previous-face]')) for (const move of layer.getAnimations()) move.finish()
  })
  await expect.poll(() => shelf.root.evaluate((el) => el.querySelectorAll('[data-shelf-changing], [data-previous-face]').length)).toBe(0)
  expect(await positions()).toEqual(before)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await shelf.spine('yume').tap()
  await expect(shelf.openBook).toHaveAttribute('data-id', 'yume')
  expect(await shelf.root.evaluate((el) => el.querySelectorAll('[data-previous-face]').length)).toBe(0)
})

test('回来的还是那个书架：封面停在屏幕上同一个地方，焦点在刚才点的那一本，书脊不再升起来一次', async ({ app, page }) => {
  // 每一帧画之前看一眼书架上正在放什么。不数 animationstart：开始以前就停到最后的，也会报一次
  await page.addInitScript((shelf) => {
    const played: string[] = []
    Object.assign(window, { played })
    const look = () => {
      const root = document.querySelector(`[data-testid="${shelf}"]`)
      for (const a of root?.getAnimations({ subtree: true }) ?? []) if (a instanceof CSSAnimation && a.playState === 'running') played.push(a.animationName)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, ids.shelf.page)
  const played = () => page.evaluate(() => [...new Set((window as unknown as { played: string[] }).played.splice(0))])
  await app.start()
  // 第一次进来照样放
  await expect.poll(played).toContain('rise')
  const cover = app.shelf.cover('rasho')
  await cover.scrollIntoViewIfNeeded()
  await expect.poll(() => entrances(app)).toEqual([])
  await app.shelf.root.evaluate((e) => Object.assign(e, { same: true }))
  const [before, top] = [await cover.boundingBox(), await scroller(app)]
  await cover.focus()
  await page.keyboard.press('Enter')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await settled(app)

  await played()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  expect(await entrances(app)).toEqual([])
  const first = await cover.boundingBox()
  await settled(app)
  // 迟来的排版变化也不能把它挪开
  await page.waitForTimeout(600)
  const later = await cover.boundingBox()
  for (const now of [first, later]) expect(Math.abs((now?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1)
  expect(Math.abs((await scroller(app)) - top)).toBeLessThanOrEqual(1)
  expect(await app.shelf.root.evaluate((e) => 'same' in e)).toBe(true)
  expect(await played()).toEqual([])
  await expect(cover).toBeFocused()
})
test('在书里的时候，书架看不见、按 Tab 也到不了；回来时摊开的已经是刚读的那一本', async ({ app, page }) => {
  await app.start()
  await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
  await app.shelf.cover('rasho').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await settled(app)
  await expect(app.shelf.root).toBeHidden()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate((id) => !!document.activeElement?.closest(`[data-testid="${id}"]`), ids.shelf.page)).toBe(false)
  }
  // 摊开的换成刚读的这一本。第一眼看到的就是新的，不是先旧后新
  const seen = page.evaluate(
    ({ shelf, open }) =>
      new Promise<string | undefined>((done) => {
        const look = () => {
          const root = document.querySelector(`[data-testid="${shelf}"]`)
          if (root?.checkVisibility({ visibilityProperty: true })) done(root.querySelector<HTMLElement>(`[data-testid="${open}"]`)?.dataset.id)
          else requestAnimationFrame(look)
        }
        look()
      }),
    { shelf: ids.shelf.page, open: ids.shelf.openBook },
  )
  await app.reader.back.click()
  expect(await seen).toBe('rasho')
  await settled(app)
})
test('点开、没放完就后退、再点开、再返回：每次都接着放，最后只剩一个画面', async ({ app, page }) => {
  await app.start()
  const cover = app.shelf.cover('rasho')
  await cover.click({ noWaitAfter: true })
  await page.waitForTimeout(60)
  await page.goBack()
  await page.waitForTimeout(60)
  await expect(app.shelf.root).toBeVisible()
  await cover.click({ force: true })
  // 原生过场播放时浏览器会拦截指针事件。让真实点击等到按钮可用。
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await settled(app)
  await expect(app.reader.root).toHaveCount(0)
  await cover.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await settled(app)
  await expect(app.reader.root).toHaveCount(1)
  await expect(app.shelf.root).toBeHidden()
})
test('从链接直接打开书、书架在后台被收走以后，回来都照常画，也不放入场动画', async ({ app, page }) => {
  await app.start('/read/rasho')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  expect(await entrances(app)).toEqual([])
  await settled(app)

  const cover = app.shelf.cover('rasho')
  await cover.scrollIntoViewIfNeeded()
  const before = await cover.boundingBox()
  await cover.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await settled(app)
  // 应用到了后台
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(app.shelf.root).toHaveCount(0)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  expect(await entrances(app)).toEqual([])
  await settled(app)
  expect(Math.abs(((await cover.boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1)
})
test('不要动画的人：马上换过去，书架一样停在原处', async ({ app, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.start()
  const cover = app.shelf.cover('rasho')
  await cover.scrollIntoViewIfNeeded()
  const before = await cover.boundingBox()
  await cover.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  expect(await page.evaluate(() => document.querySelectorAll('[data-passage-ghost], [data-passage-sheet][data-passing]').length)).toBe(0)
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  expect(Math.abs(((await cover.boundingBox())?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1)
})
test('浏览器在拍完快照前取消开书动画：仍能进书、退出，页面没有未处理的异常', async ({ app, page }) => {
  await app.start()
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (update) => {
      const move = start(update)
      move.skipTransition()
      return move
    }
  })
  await app.shelf.cover('rasho').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await settled(app)
  await expect(app.critical).toBeHidden()
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await settled(app)
})
test('动画一直不报放完：过几秒自己收起来，整章照样排好', async ({ app, page }) => {
  await app.start()
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (update) => {
      const move = start(update)
      void move.ready.then(
        () => {
          for (const a of document.getAnimations()) {
            if (a.effect instanceof KeyframeEffect && a.effect.pseudoElement?.startsWith('::view-transition')) a.pause()
          }
        },
        () => {},
      )
      return move
    }
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const it = animate.apply(this, args)
      it.pause()
      return it
    }
  })
  await app.shelf.cover('rasho').click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  await settled(app)
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('html[data-passage]')).toHaveCount(0, { timeout: 10_000 })
  await settled(app)
})
