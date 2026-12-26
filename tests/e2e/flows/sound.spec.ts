import type { Locator } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { file } from '../../files/rain.ts'
import { lyrics, partly, recording, wrong } from '../../files/recording.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

const last = async (app: App) => (await app.heard()).at(-1)
async function openForm(app: App, id = 'rasho') {
  const reader = await app.openBook(id)
  await reader.openSound()
  await reader.sound.upload.click()
  await expect(app.recording.dialog).toBeVisible()
  return reader
}

test.describe('收藏里一次只念一条', () => {
  /** 出声的按钮自己换回来，就是念完了 */
  const done = async (app: App, button: Locator) => {
    await expect(button).toHaveAttribute('data-state', 'sounding')
    // 有录音的，放的是书里那一句，有几秒长
    await expect(button).not.toHaveAttribute('data-state', 'sounding', { timeout: 15_000 })
    // 要是会接着放下一条，这么久早就响了
    await app.page.waitForTimeout(1200)
  }
  test('念一个词、念一句原句，念完都自己停，不接着念下一条，也没有播放条', async ({ app }) => {
    await app.start('/favorites')
    const f = app.favorites
    await f.speak('瓜実顔').click()
    await done(app, f.speak('瓜実顔'))
    expect(await app.heard()).toEqual(['朗读 瓜実顔'])
    await expect(app.mini.bar).toHaveCount(0)

    await f.kind('sentence').click()
    const play = f.items.first().getByTestId(ids.favorites.itemPlay)
    await play.click()
    await done(app, play)
    expect(await app.heard()).toHaveLength(2)
    await expect(app.mini.bar).toHaveCount(0)
    await expect(f.detail.root).toHaveCount(0)
  })
  test('详情里念单词、念原句，也都是念完就停，没有播放条', async ({ app }) => {
    await app.start('/favorites')
    const { detail } = app.favorites
    await app.favorites.open('瓜実顔')
    await detail.speak.click()
    await done(app, detail.speak)
    expect(await app.heard()).toEqual(['朗读 瓜実顔'])
    await detail.play.click()
    await done(app, detail.play)
    expect(await app.heard()).toHaveLength(2)
    await expect(app.mini.bar).toHaveCount(0)
  })
  test('念到一半换一条，前一条停下，只念新的；再点一下就停', async ({ app }) => {
    await app.start('/favorites')
    const f = app.favorites
    await app.page.evaluate(() => Object.assign(window, { speechMs: 20_000 }))
    await f.speak('瓜実顔').click()
    await expect(f.speak('瓜実顔')).toHaveAttribute('data-state', 'sounding')
    await f.speak('判然').click()
    await expect(f.speak('判然')).toHaveAttribute('data-state', 'sounding')
    await expect(f.speak('瓜実顔')).not.toHaveAttribute('data-state', 'sounding')
    await f.speak('判然').click()
    await expect(f.speak('判然')).not.toHaveAttribute('data-state', 'sounding')
    await app.page.waitForTimeout(1000)
    expect(await app.heard()).toHaveLength(2)
  })
  test('标题栏、两个菜单、选多条的操作栏里，都没有连着放的入口', async ({ app, page }) => {
    await app.start('/favorites')
    const f = app.favorites
    const named = (root: Locator) => root.locator('button,[role=menuitem]').evaluateAll((list) => list.map((el) => (el as HTMLElement).dataset.testid ?? ''))
    const { menuSelect, menuCopyAll, menuTags, mine, clearSamples, menuDetails, menuEdit, menuTag, menuCopy, menuGoTo, menuRemove, pickExit, pickAll, pickTag, pickCopy, pickRemove } = ids.favorites
    // 列表以外能按的，一样样都认得
    const head = new Set(await named(f.root.locator('header')))
    const { kind, filter, sort, columns, searchOpen, more, add } = ids.favorites
    const layout = head.has(ids.favorites.display) ? ids.favorites.display : columns
    expect([...head].filter((id) => id !== searchOpen).sort()).toEqual([kind, filter, sort, layout, more, add].sort())
    await page.getByTestId(more).click()
    await expect(page.getByTestId(menuSelect)).toBeVisible()
    expect(await named(page.getByRole('menu'))).toEqual([menuSelect, menuCopyAll, menuTags, mine, clearSamples])
    await page.keyboard.press('Escape')
    await f.item('瓜実顔').click({ button: 'right' })
    await expect(f.menuItem('Details')).toBeVisible()
    expect(await named(page.getByRole('menu'))).toEqual([menuDetails, menuEdit, menuTag, menuCopy, menuGoTo, menuSelect, menuRemove])
    await f.menuItem('Select').click()
    await expect(f.pick.count).toContainText('1')
    expect((await named(f.pick.bar)).filter((id) => id !== searchOpen && id !== filter).sort()).toEqual([pickExit, pickAll].sort())
    const below = page.getByRole('toolbar', { name: text('favorites', 'pick.actions') })
    expect(await named(below)).toEqual([pickTag, pickCopy, pickRemove])
    expect(await app.heard()).toHaveLength(0)
  })
  test('后台正听着的书让它先念，念完书还在播放条上，按一下接着听', async ({ app }) => {
    const reader = await app.openBook('yume')
    await reader.playInBackground()
    await reader.toggleSound()
    await expect(reader.root).toHaveAttribute('data-playback', 'playing')
    await reader.back.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await app.nav.favorites.click()
    const place = async () => (await app.mini.bar.getAttribute('data-id')) ?? ''
    const before = await place()
    await app.favorites.speak('瓜実顔').click()
    // 点之前书还在往下念，停下来以后的那一句才是要留住的
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    const at = await place()
    expect(at >= before).toBe(true)
    await done(app, app.favorites.speak('瓜実顔'))
    expect(await last(app)).toBe('朗读 瓜実顔')
    await expect(app.mini.bar).toHaveAttribute('data-state', 'paused')
    await expect(app.mini.bar).toHaveAttribute('data-id', at)
    await app.mini.toggle.click()
    await expect(app.mini.bar).toHaveAttribute('data-state', 'playing')
    await expect(app.mini.bar).toHaveAttribute('data-id', /^yume\//)
  })
})

test('长章打开解释仍有时间段，拖到最右能播放最后一句', async ({ app, page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await reader.tapTo('quiet')
  await reader.word('c002-0002', 0).click()
  await expect(reader.analysis).toBeVisible()
  await reader.showBar()
  const { rail } = reader.sound
  await expect.poll(() => rail.evaluate((el) => el.children.length > 0 && [...el.children].every((node) => node.getBoundingClientRect().width > 0))).toBe(true)
  const final = await rail.getAttribute('aria-valuemax')
  expect(Number(final) - Number(await rail.getAttribute('aria-valuemin')) + 1).toBeGreaterThan(38)
  const bounds = await rail.boundingBox()
  if (!bounds || !final) throw new Error('时间轴未显示')
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(bounds.x + 1, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width + 1, y, { steps: 5 })
  await page.mouse.up()
  await expect(rail).toHaveAttribute('aria-valuenow', final)
})

test.describe('配上录音', () => {
  test('只有录音，没有歌词，也能配上，并写明时间是估计的；关掉再打开还在', async ({ app, page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const reader = await openForm(app)
    await expect(app.recording.submit).toBeDisabled()
    await app.recording.sound.setInputFiles(recording())
    await expect(app.recording.dialog).toContainText('my.m4b')
    await expect(app.recording.status).toContainText('估计')
    await app.recording.submit.click()
    await expect(app.recording.dialog).toBeHidden()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toContainText('估计')
    await expect(reader.plate).not.toContainText(text('reader', 'scrollTip'))
    await expect(app.toast).toContainText(text('sound', 'attached'))
    await expect
      .poll(async () => {
        const [panel, notice, bar] = await Promise.all([reader.sound.panel.boundingBox(), app.toast.boundingBox(), reader.sound.bar.boundingBox()])
        return !!panel && !!notice && !!bar && panel.y + panel.height < notice.y && notice.y + notice.height + 8 <= bar.y
      })
      .toBe(true)

    await app.reopen()
    await reader.toggleSound()
    await expect.poll(() => last(app)).toMatch(/^录音 /)
  })
  test('录音和歌词一起选：点哪句就从哪句播放', async ({ app }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording())
    await app.recording.lyrics.setInputFiles(lyrics())
    await expect(app.recording.status).toContainText('对上了')
    await app.recording.submit.click()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toContainText('6 句都已和正文对齐')
    await reader.sound.close.click()
    await reader.sentence('c001-0004').click()
    await reader.listenAction.click()
    await expect.poll(() => last(app)).toBe('录音 24.0')
  })
  test('录音还没有打开完就选了歌词，两个都在', async ({ app }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording('big.m4b', 'slow'))
    await app.recording.lyrics.setInputFiles(lyrics())
    await expect(app.recording.dialog).toContainText('big.m4b')
    await app.recording.submit.click()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toContainText('6 句都已和正文对齐')
  })
  test('先配录音，以后再补歌词，不用重新选录音；撤销就回到估计的', async ({ app }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording())
    await app.recording.submit.click()
    await reader.openSound()
    await reader.sound.replace.click()
    await expect(app.recording.dialog).toContainText('my.m4b')
    await expect(app.recording.submit).toBeDisabled()
    await app.recording.lyrics.setInputFiles(partly())
    await app.recording.submit.click()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toContainText('6 句里有 5 句')
    await app.undo.click()
    await expect(reader.sound.voice('recording')).toContainText('估计')
  })
  test('打不开的录音说明原因，换一个就行', async ({ app }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording('bad.mp3', 'bad'))
    await expect(app.recording.status).toHaveAttribute('data-state', 'error')
    await expect(app.recording.submit).toBeDisabled()
    await app.recording.sound.setInputFiles(recording())
    await expect(app.recording.status).toHaveAttribute('data-state', 'ready')
    await app.recording.cancel.click()
    await expect(app.recording.dialog).toBeHidden()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toBeHidden()
  })
  test('歌词对不上就不用，列出是哪一行；去掉歌词可以只配录音', async ({ app }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording())
    await app.recording.lyrics.setInputFiles(wrong())
    await expect(app.recording.status).toHaveAttribute('data-state', 'error')
    // 第一行是书名，所以这一句是文件里的第 3 行
    await expect(app.recording.problems).toContainText('一人の下人が、門の下で雪を見ていた。')
    await expect(app.recording.problems).toContainText('第 3 行')
    await expect(app.recording.submit).toBeDisabled()
    await app.recording.lyrics.setInputFiles(lyrics(['吾輩は猫である。', '名前はまだ無い。']))
    await expect(app.recording.status).toContainText('选错了')
    await app.recording.clearLyrics.click()
    await app.recording.submit.click()
    await reader.openSound()
    await expect(reader.sound.voice('recording')).toContainText('估计')
  })
  test('把时间存成歌词文件，拿回来还能用', async ({ app, page }) => {
    const reader = await openForm(app)
    await app.recording.sound.setInputFiles(recording())
    await app.recording.lyrics.setInputFiles(partly())
    await app.recording.submit.click()
    const download = page.waitForEvent('download')
    await reader.openSound()
    await reader.sound.save.click()
    const saved = await download
    expect(saved.suggestedFilename()).toBe('羅生門.lrc')
    const path = await saved.path()
    await reader.openSound()
    await reader.sound.replace.click()
    await app.recording.lyrics.setInputFiles(path)
    await expect(app.recording.status).toContainText(text('sound', 'form.partial', { total: 6, count: 5, missing: 1 }))
  })
})

test('歌词只对上五句，直接配上并打开缺失的第三句', async ({ app }) => {
  const reader = await openForm(app)
  await app.recording.sound.setInputFiles(recording())
  await app.recording.lyrics.setInputFiles(partly())
  await expect(app.recording.status).toContainText(text('sound', 'form.partial', { total: 6, count: 5, missing: 1 }))
  await app.recording.fix.click()
  await expect(reader.correction.line('c001-0003')).toHaveAttribute('aria-current', 'true')
  await expect(reader.correction.line('c001-0003')).toContainText('约')
})
test('没有时间的句子：连续播放时跳过，从它开始就从前一句读起', async ({ app }) => {
  const reader = await openForm(app)
  await app.recording.sound.setInputFiles(recording())
  await app.recording.lyrics.setInputFiles(partly())
  await app.recording.submit.click()
  await reader.toggleSound()
  await reader.sound.next.click()
  await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  await reader.sound.next.click()
  await expect(reader.sentence('c001-0004')).toHaveAttribute('data-on', 'true')
  await reader.sentence('c001-0003').click()
  await reader.listenAction.click()
  await expect(reader.sentence('c001-0002')).toHaveAttribute('data-on', 'true')
  await expect.poll(() => last(app)).toBe('录音 8.0')
})

test('印在插图里的字：歌词照样能用，播到那里说一声', async ({ app }) => {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await reader.openSound()
  await reader.sound.upload.click()
  await app.recording.sound.setInputFiles(recording())
  // 彩页在第一章前面。第 1 行是彩页上的字，录音里读了，原文里没有
  await app.recording.lyrics.setInputFiles(lyrics(['登場人物の紹介', '一　雪の朝', '平塚先生が雪を見た。']))
  await expect(app.recording.status).toContainText('印在插图里')
  await app.recording.submit.click()
  await reader.openSound()
  await expect(reader.sound.voice('recording')).toBeVisible()
  await reader.sound.close.click()
  await reader.sentence('c002-0001').click()
  await reader.listenAction.click()
  await expect.poll(() => last(app)).toBe('录音 8.0')
})
