/**
 * 模块 1 & 2 E2E：离线阅读、系统返回键（含根页退后台再恢复）、强停重开续播、
 * 前台与按 Home 后 Media3 YuiBookPlaybackService 存活、后台进度前进、
 * 锁屏/媒体键切下一句/上一句/暂停、倍速/单句循环/跟读与进度持久化。
 */
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, coldStart, ensureSerial, mainActivity, pkg } from './helper.mjs'

const serviceRunning = () => adb('dumpsys', 'activity', 'services', pkg).includes('YuiBookPlaybackService')
const mediaSessionActive = () => adb('dumpsys', 'media_session').includes(pkg)

// 保持真实按下状态，不用连续短按代替。只旁听桥接事件，回执完全由应用发送。
function hold(key, ms) {
  adb('input', 'keyevent', '--duration', String(ms), key)
}

async function heldTurns(page, delta, ms) {
  const probe = await page.evaluateHandle(async () => {
    const events = []
    const listener = await window.Capacitor.Plugins.YuiBook.addListener('readerTurn', (event) => {
      events.push({ delta: event.delta, time: performance.now() })
    })
    return { events, listener }
  })
  try {
    hold(delta > 0 ? 'KEYCODE_VOLUME_DOWN' : 'KEYCODE_VOLUME_UP', ms)
    const events = await probe.evaluate((p) => p.events)
    expect(events.length).toBeGreaterThan(1)
    expect(events.every((e) => e.delta === delta)).toBe(true)
    await page.waitForTimeout(450)
    expect(await probe.evaluate((p) => p.events.length)).toBe(events.length)
    return events.map((e) => e.time - events[0].time)
  } finally {
    await probe.evaluate((p) => p.listener.remove())
    await probe.dispose()
  }
}

async function volumeFlow() {
  const { device, page, by } = await coldStart({ clearData: true })
  const volume = () => Number(adb('cmd', 'media_session', 'volume', '--stream', '3', '--get').match(/volume is (\d+)/)?.[1])
  const original = volume()
  const reader = by(ids.reader.page)
  const track = by(ids.reader.scroller)
  const top = () => track.evaluate((el) => el.scrollTop)
  const pause = () => by(ids.sound.toggle).click()
  const down = () => adb('input', 'keyevent', 'KEYCODE_VOLUME_DOWN')
  const up = () => adb('input', 'keyevent', 'KEYCODE_VOLUME_UP')
  try {
    await by(ids.shelf.read).click()
    await expect(reader).toHaveAttribute('data-state', 'ready', { timeout: 25000 })
    await expect(reader).toHaveAttribute('data-layout', 'scroll')
    const height = await page.evaluate(() => innerHeight)
    await page.waitForTimeout(500)
    const start = await top()
    // 短按只翻一页，并核对第一次滚动就已到位。
    const scroll = await track.evaluateHandle((el) => {
      const seen = { first: null }
      el.addEventListener(
        'scroll',
        () => {
          seen.first = el.scrollTop
        },
        { once: true },
      )
      return seen
    })
    down()
    await expect.poll(top).toBeGreaterThan(start + height * 0.7)
    await expect.poll(() => scroll.evaluate((seen) => seen.first)).toBeGreaterThan(start + height * 0.7)
    expect(await top()).toBeLessThan(start + height * 0.9)
    expect(volume()).toBe(original)
    up()
    await expect.poll(top).toBeLessThan(start + 5)
    expect(volume()).toBe(original)
    console.log('PASS  竖屏音量键短按只翻一页，系统音量保持不变')
    await heldTurns(page, 1, 800)
    expect(await top()).toBeGreaterThan(start + height * 1.4)
    await heldTurns(page, -1, 950)
    await expect.poll(top).toBeLessThan(start + 5)
    expect(volume()).toBe(original)
    console.log('PASS  竖屏长按双向连翻，松开即停')
    await by(ids.reader.barToggle).click()
    await pause()
    await expect(reader).toHaveAttribute('data-playback', 'playing')
    await expect.poll(() => page.evaluate(async () => (await window.Capacitor.Plugins.YuiBookPlayer.getState()).playing), { timeout: 15000 }).toBe(true)
    hold(original > 0 ? 'KEYCODE_VOLUME_DOWN' : 'KEYCODE_VOLUME_UP', 800)
    await expect.poll(volume).not.toBe(original)
    await pause()
    await expect(reader).toHaveAttribute('data-playback', 'paused')
    // 从播放条进入声音快捷面板，在最窄的播放条上也能设置，随后恢复初始值。
    await by(ids.sound.source).click()
    const option = (id, value) => by(id).and(page.locator(`[data-id="${value}"]`))
    await option(ids.sound.rateOption, '1.5').click()
    const native = () => page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    await expect.poll(async () => (await native()).speed).toBeCloseTo(1.5, 1)
    await option(ids.sound.practice, 'loop').click()
    await expect.poll(async () => (await native()).repeat).toBe('sentence')
    await option(ids.sound.practice, 'gap').click()
    await expect.poll(async () => (await native()).gap).toBe(true)
    await expect.poll(async () => (await native()).repeat).not.toBe('sentence')
    await option(ids.sound.practice, 'normal').click()
    await option(ids.sound.rateOption, '1').click()
    await expect.poll(async () => (await native()).gap).toBe(false)
    await by(ids.sound.settings).click()
    await expect(by(ids.sound.backgroundSwitch)).toBeVisible()
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.sound.panel)).toBeVisible()
    await by(ids.sound.panelClose).click()
    await expect(by(ids.sound.panel)).toBeHidden()
    const paused = await top()
    const after = volume()
    down()
    await expect.poll(top).toBeGreaterThan(paused + height * 0.6)
    expect(volume()).toBe(after)
    console.log('PASS  播放录音时音量键交给系统，手动暂停后直接翻页')
    adb('wm', 'user-rotation', 'lock', '1')
    await expect.poll(() => page.evaluate(() => innerWidth > innerHeight)).toBe(true)
    await expect(reader).toHaveAttribute('data-layout', /one|two/)
    await page.waitForTimeout(650)
    const pos = () => track.evaluate((el) => el.getBoundingClientRect().left)
    const transitions = await track.evaluateHandle((el) => {
      const seen = []
      el.addEventListener('transitionrun', (e) => {
        if (e.target === el) seen.push(e.propertyName)
      })
      return seen
    })
    const first = await pos()
    const width = await page.evaluate(() => innerWidth)
    down()
    await expect.poll(pos).toBeCloseTo(first - width, 0)
    up()
    await expect.poll(pos).toBeCloseTo(first, 0)
    expect(await transitions.jsonValue()).not.toContain('transform')
    expect(volume()).toBe(after)
    console.log('PASS  横屏分页前进和后退')
    const times = await heldTurns(page, 1, 3200)
    expect(times[1]).toBeGreaterThan(250)
    const medianGap = (from, to) => {
      const gaps = times
        .slice(1)
        .flatMap((t, i) => (times[i] >= from && times[i] < to ? [t - times[i]] : []))
        .sort((a, b) => a - b)
      expect(gaps.length).toBeGreaterThanOrEqual(2)
      return gaps[Math.floor(gaps.length / 2)]
    }
    const slow = medianGap(250, 1000)
    const medium = medianGap(1000, 2000)
    const fast = medianGap(2000, 3100)
    console.log('长按翻页间隔（毫秒）', { slow, medium, fast })
    expect(slow).toBeGreaterThan(medium)
    expect(medium).toBeGreaterThan(fast)
    expect(volume()).toBe(after)
  } finally {
    adb('wm', 'user-rotation', 'free')
    if (Number.isFinite(original)) adb('cmd', 'media_session', 'volume', '--stream', '3', '--set', String(original))
    await device.close()
  }
}

async function readAndBackFlow() {
  // 翻页用例会留下录音进度和方向，独立验证系统返回与续播。
  const { device, page, by } = await coldStart({ clearData: true })
  try {
    await by(ids.shelf.read).click()
    const reader = by(ids.reader.page)
    await expect(reader).toHaveAttribute('data-id', 'yume', { timeout: 20000 })
    await expect(reader).toHaveAttribute('data-layout', 'scroll')
    await expect(reader).toHaveAttribute('data-state', 'ready')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const target = 'c001-0012'
    const sentence = by(ids.reader.sentence)
      .and(page.locator(`[data-id="${target}"]`))
      .last()
    const word = sentence.getByTestId(ids.reader.word).and(page.locator('[data-id="0"]'))
    await word.waitFor({ state: 'attached' })
    // 目标句放在书眉下面，等滚动和字体稳定后再点，避免把上文当成首句。
    await word.evaluate((el) => {
      const track = el.closest('[data-reader-track]')
      const head = document.querySelector('[data-reader-header]')
      track.scrollTop += el.getBoundingClientRect().top - (head?.getBoundingClientRect().bottom ?? 72) - 16
    })
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))
    await expect(word).toBeInViewport({ ratio: 0.9 })
    const text = await sentence.evaluate((el) => {
      const c = el.cloneNode(true)
      for (const rt of c.querySelectorAll('rt')) rt.remove()
      return c.textContent.trim()
    })

    await word.click()
    await expect(by(ids.reader.actions)).toBeVisible()
    await by(ids.reader.explain).click()
    await expect(by(ids.reader.analysis)).toHaveAttribute('data-id', target, { timeout: 15000 })

    // 第 1 次返回：关闭详解面板，留在阅读页
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.reader.analysis)).toBeHidden()
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))
    await expect(word).toBeInViewport()
    await expect(reader).toBeVisible()

    // 第 2 次返回：退回书架并核对阅读进度
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text, { timeout: 15000 })

    // 第 3 次返回（根页面）：退到后台（minimizeApp），再拉回前台状态完好
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await new Promise((r) => setTimeout(r, 800))
    adb('am', 'start', '-W', '-n', mainActivity)
    await expect(by(ids.shelf.openBook)).toHaveAttribute('data-id', 'yume', { timeout: 15000 })
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text)
    console.log('PASS  离线阅读第 12 句详解、三次系统返回（含根页退后台恢复）')
    return { text, target }
  } finally {
    await device.close()
  }
}

async function backgroundPlaybackAndMediaKeys({ text, target }) {
  const { device, page, by } = await coldStart()
  try {
    await expect(by(ids.shelf.text).locator('[data-when=here]')).toHaveText(text, { timeout: 15000 })
    await by(ids.shelf.play).click()
    await expect(by(ids.reader.page)).toHaveAttribute('data-playback', 'playing', { timeout: 20000 })
    await expect(by(ids.reader.sentence).and(page.locator('[data-on=true]')).last()).toHaveAttribute('data-id', target)
    console.log('PASS  强停重开后书架高亮与续播均在第 12 句')

    await expect.poll(serviceRunning, { timeout: 8000 }).toBe(true)
    await expect.poll(mediaSessionActive, { timeout: 8000 }).toBe(true)
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).bookId, { timeout: 8000 }).toBe('yume')

    const beforeBg = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(beforeBg.active).toBe(true)

    // 按 Home 切后台持续播放 2.5 秒，验证后台进度真实前进
    adb('input', 'keyevent', 'KEYCODE_HOME')
    await new Promise((r) => setTimeout(r, 2500))
    await expect.poll(serviceRunning, { timeout: 8000 }).toBe(true)
    await expect.poll(mediaSessionActive, { timeout: 8000 }).toBe(true)
    const afterBg = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(afterBg.position).toBeGreaterThan(beforeBg.position + 0.5)
    console.log(`PASS  按 Home 切后台后 Media3 持续播放前进 (${beforeBg.position.toFixed(2)}s -> ${afterBg.position.toFixed(2)}s)`)

    // 媒体键下一句 / 上一句控制
    const idxBeforeNext = afterBg.sentenceIndex
    adb('input', 'keyevent', 'KEYCODE_MEDIA_NEXT')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).sentenceIndex, { timeout: 6000 }).toBe(idxBeforeNext + 1)

    adb('input', 'keyevent', 'KEYCODE_MEDIA_PREVIOUS')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).sentenceIndex, { timeout: 6000 }).toBe(idxBeforeNext)
    console.log('PASS  后台媒体键 KEYCODE_MEDIA_NEXT / PREVIOUS 精确切句')

    // 倍速、单句循环、跟读配置校验
    await page.evaluate(async () => {
      await window.Capacitor.Plugins.YuiBookPlayer.setSpeed({ rate: 1.5 })
      await window.Capacitor.Plugins.YuiBookPlayer.setRepeat({ mode: 'sentence' })
      await window.Capacitor.Plugins.YuiBookPlayer.setGap({ on: true })
    })
    const optsState = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
    expect(optsState.speed).toBeCloseTo(1.5, 1)
    expect(optsState.repeat).toBe('sentence')
    expect(optsState.gap).toBe(true)

    // 媒体暂停并核对进度已持久化
    adb('input', 'keyevent', 'KEYCODE_MEDIA_PAUSE')
    await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).playing, { timeout: 6000 }).toBe(false)
    const pending = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getPendingProgress({ space: '' }))
    expect(pending.has).toBe(true)
    expect(pending.bookId).toBe('yume')
    console.log(`PASS  媒体暂停与进度持久化生效 (${pending.sentenceId})`)
  } finally {
    await device.close()
  }
}

async function main() {
  ensureSerial()
  if (!process.argv.includes('--media-only')) await volumeFlow()
  if (process.argv.includes('--volume-only')) return
  await backgroundPlaybackAndMediaKeys(await readAndBackFlow())
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
