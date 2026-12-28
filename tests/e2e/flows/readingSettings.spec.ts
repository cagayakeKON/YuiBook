import { ids } from '@yuibook/web/src/testids.ts'
import { GOOD } from '../../fakes/services.ts'
import { sentencesIn } from '../../fakes/writer.ts'
import type { Reader } from '../pages/reader.ts'
import { expect, test } from '../test.ts'

const id = 'c001-0003'
const narrow = { width: 360, height: 800 }
const tall = { width: 820, height: 1180 }
const wide = { width: 1180, height: 820 }

async function choose(reader: Reader, mode: 'peek' | 'inline' | 'card' | 'split') {
  await reader.showHeader()
  await reader.openTapSettings()
  await reader.settings.mode(mode).click()
  await expect(reader.settings.mode(mode)).toHaveAttribute('aria-pressed', 'true')
  await reader.settings.close.click()
  await expect(reader.settings.panel).toBeHidden()
}

test('手机齿轮有四页，声音入口保留即时操作，设置只列配置', async ({ app, page }) => {
  await page.setViewportSize(narrow)
  const reader = await app.openBook('yume')
  await reader.openSettings()
  await expect(page.getByTestId(ids.reader.settingsTab)).toHaveCount(4)
  for (const target of [ids.reader.find, ids.reader.lookUp]) await expect(reader.settings.panel.getByTestId(target)).toBeVisible()
  await reader.settings.tab('tap').click()
  await expect(reader.settings.mode('split')).toHaveAttribute('aria-pressed', 'true')
  await expect(reader.settings.action('actions').getByRole('radio')).toBeChecked()
  await reader.settings.close.click()
  await reader.openSound()
  await expect(reader.sound.panel.getByTestId(ids.reader.tap)).toHaveCount(0)
  await expect(reader.sound.panel.getByTestId(ids.sound.rateOption)).toHaveCount(4)
  for (const mode of ['loop', 'gap', 'normal'] as const) {
    await reader.sound.practice(mode).click()
    await expect(reader.sound.practice(mode)).toHaveAttribute('aria-pressed', 'true')
    await expect(reader.sound.panel.locator('[aria-pressed=true]').and(page.getByTestId(ids.sound.practice))).toHaveCount(1)
  }
  await page.getByTestId(ids.sound.settings).click()
  await expect(reader.settings.tab('audio')).toHaveAttribute('aria-pressed', 'true')
  await expect(reader.sound.background).toBeVisible()
  await expect(reader.sound.correct).toBeVisible()
  for (const key of [ids.sound.rateOption, ids.sound.practice, ids.sound.toggle, ids.sound.next, ids.sound.previous, ids.sound.rail]) await expect(reader.settings.panel.getByTestId(key)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(reader.sound.panel).toBeVisible()
  await reader.sound.close.click()
  await expect(reader.settings.panel).toBeHidden()
})

test('四种详解共用原句，切换不改变点句行为，词语在转屏和设置返回时保持', async ({ app, page, services }) => {
  test.slow()
  await page.setViewportSize(tall)
  const reader = await app.openBook('yume')
  for (const mode of ['peek', 'inline', 'card', 'split'] as const) {
    await choose(reader, mode)
    await reader.openQuietly(id)
    await expect(reader.analysis).toHaveAttribute('data-mode', mode)
    await expect(reader.translation).toBeVisible()
    if (mode === 'inline' || mode === 'peek') {
      if (mode === 'inline') {
        const sentence = await reader.sentence(id).boundingBox()
        const box = await reader.analysis.boundingBox()
        expect(box && sentence && (box.y + box.height <= sentence.y || box.y >= sentence.y + sentence.height)).toBe(true)
      }
      await page.getByTestId(ids.reader.expandAnalysis).click()
      await expect(reader.handle).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(reader.analysis).toHaveAttribute('data-mode', mode)
    }
    if (mode === 'card') {
      await reader.pickWord('女')
      await page.setViewportSize(wide)
      await expect(reader.analysis).toHaveAttribute('data-reader-aside', '')
      await expect(reader.picked).toHaveAttribute('data-id', '女')
      await reader.openSettings()
      await reader.settings.tab('tap').click()
      await expect(page.getByTestId(ids.reader.analysisMode)).toHaveCount(0)
      await reader.settings.close.click()
      await page.setViewportSize(tall)
      await expect(reader.analysis).toHaveAttribute('data-mode', 'card')
      await expect(reader.picked).toHaveAttribute('data-id', '女')
    }
    await reader.close.click()
    await expect(reader.analysis).toBeHidden()
  }
  expect(services.count.asked).toBe(0)
})
test('速览上下拉、卡片右滑和在译注外滚动正文', async ({ app, page }) => {
  test.slow()
  await page.setViewportSize(narrow)
  const reader = await app.openBook('yume')
  async function drag(handle: string, x: number, y: number) {
    const grip = page.getByTestId(handle)
    await grip.hover({ position: { x: 10, y: 5 } })
    const box = await grip.boundingBox()
    if (!box) throw Error('缺少拖动区域')
    await page.mouse.down()
    await page.mouse.move(box.x + 10 + x, box.y + 5 + y, { steps: 8 })
    await page.mouse.up()
  }
  await choose(reader, 'peek')
  await reader.openQuietly(id)
  await drag(ids.reader.briefHandle, 0, -80)
  await expect(reader.handle).toBeVisible()
  await page.keyboard.press('Escape')
  await drag(ids.reader.briefHandle, 0, 80)
  await expect(reader.analysis).toBeHidden()
  await choose(reader, 'card')
  await reader.openQuietly(id)
  await drag(ids.reader.cardHandle, 100, 0)
  await expect(reader.analysis).toBeHidden()
  await choose(reader, 'inline')
  await reader.openQuietly(id)
  await expect(reader.analysis).toHaveAttribute('data-mode', 'inline')
  // 自动让位也会触发 scroll。用手指落下后再滚动，才能覆盖手动收起路径。
  await reader.scroller.evaluate((el) => {
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }))
    el.scrollBy(0, 70)
  })
  await expect(reader.analysis).toBeHidden()
})
test('速览等待解释时展开、转屏、返回均沿用第一次请求，笔记直接编辑', async ({ app, page, services }) => {
  test.slow()
  await page.setViewportSize(tall)
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.paste.click()
  await app.importing.text.fill('母が駅で古い友だちに会った。')
  await app.importing.language('ja').click()
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await choose(reader, 'peek')
  services.thinking = 1600
  await reader.openQuietly('c001-0001')
  await expect(reader.explain.asking).toBeVisible()
  await page.getByTestId(ids.reader.expandAnalysis).click()
  await page.setViewportSize(wide)
  await expect(reader.translation).toBeVisible()
  await page.setViewportSize(tall)
  await expect(reader.handle).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(reader.analysis).toHaveAttribute('data-mode', 'peek')
  await reader.menu('Note')
  await expect(reader.note).toBeFocused()
  await reader.note.fill('写在这里')
  await reader.note.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(1, 3))
  await page.setViewportSize(wide)
  await expect(reader.note).toHaveValue('写在这里')
  await page.setViewportSize(tall)
  await expect(reader.note).toHaveValue('写在这里')
  await expect(reader.note).toBeFocused()
  expect(await reader.note.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([1, 3])
  expect(services.chats.map(sentencesIn).filter((s) => s.length)).toHaveLength(1)
})
test('详解和弹窗配色独立保存，嵌套菜单按弹窗开关，退出阅读恢复应用外观', async ({ app, page }) => {
  test.slow()
  await page.setViewportSize(narrow)
  await page.emulateMedia({ colorScheme: 'light' })
  const reader = await app.openBook('yume')
  await reader.openQuietly(id)
  const paper = 'rgb(58, 58, 58)'
  const background = async (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
  const scheme = () => page.locator('body').evaluate((el) => getComputedStyle(el).colorScheme)
  const before = await scheme()
  for (const [analysis, dialogs] of [
    [false, false],
    [true, false],
    [true, true],
    [false, true],
  ] as const) {
    await reader.openSettings()
    await reader.settings.tab('color').click()
    await reader.settings.paper('dark').click()
    await page.getByTestId(ids.reader.analysisPaper).setChecked(analysis)
    await page.getByTestId(ids.reader.dialogPaper).setChecked(dialogs)
    await expect(reader.settings.panel).toHaveCSS('color-scheme', dialogs ? 'dark' : before)
    await reader.settings.close.click()
    await expect(reader.analysis).toHaveCSS('color-scheme', analysis ? 'dark' : before)
    await page.getByTestId(ids.reader.more).click()
    await expect(page.getByRole('menu')).toBeVisible()
    expect((await background('.MuiMenu-paper')) === paper).toBe(dialogs)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
  }
  await app.reopen()
  await reader.openSettings()
  await reader.settings.tab('color').click()
  await expect(page.getByTestId(ids.reader.dialogPaper)).toBeChecked()
  await expect(page.getByTestId(ids.reader.analysisPaper)).not.toBeChecked()
  await reader.settings.close.click()
  await reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  expect(await scheme()).toBe(before)
})

test('收藏单词直达完整详解，下一次搜索仍使用底部速览，仅定位时不开详解', async ({ app, page, services }) => {
  test.slow()
  await page.setViewportSize(narrow)
  const reader = await app.openBook('yume')
  await choose(reader, 'peek')
  await reader.back.click()
  await app.nav.favorites.click()
  await app.favorites.open('瓜実顔')
  await app.favorites.detail.toBook.click()
  await expect(reader.analysis).toHaveAttribute('data-mode', 'split')
  await expect(reader.picked).toHaveAttribute('data-id', '瓜実顔')
  await expect(reader.picked).toBeInViewport()
  await reader.close.click()
  const search = async () => {
    await reader.showHeader()
    await reader.openFind()
    await reader.find.input.fill('瓜実顔')
    await reader.find.item(id).click()
  }
  await search()
  await expect(reader.analysis).toHaveAttribute('data-mode', 'peek')
  await reader.close.click()
  await reader.showHeader()
  await reader.openTapSettings()
  await reader.settings.search('locate').click()
  await reader.settings.close.click()
  await search()
  await expect(reader.sentence(id)).toHaveAttribute('data-located', 'true')
  await expect(reader.analysis).toBeHidden()
  expect(services.count.asked).toBe(0)
})
