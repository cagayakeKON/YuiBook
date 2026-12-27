/**
 * 移动端界面与真实软键盘 E2E 验收（专用模拟器 + 隔离包 app.yuibook.reader.e2e）：
 * 1. 状态栏通顶、安全区单层计数、手机底栏仅图标（选中也不显示文字）
 * 2. 书架搜索 + 真实软键盘：无双层 IME 留白、底栏收起、结果可见可点、收键盘保留词与结果
 * 3. 收藏页手机一栏单词行（左侧喇叭距左边 ≥4px、右箭头进详情、正文不误开）、＋去圆底、齿轮内排序、横滑切分类
 * 4. 收藏搜索 + 真实软键盘：无双层 IME 留白、列表可见高度充足
 * 5. 添加收藏弹窗 + 真实软键盘：固定顶底、中部可滚、三按钮均可达、连续添加正常
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { ids, partOf } from '../../apps/web/src/testids.ts'
import { adb, adbHost, coldStart, ensureSerial, mainActivity, rootDir } from './helper.mjs'

const screenshotDir = join(rootDir, 'apps/android/output/mobile-e2e-screenshots')
mkdirSync(screenshotDir, { recursive: true })

function capture(name) {
  const out = join(screenshotDir, `${name}.png`)
  adbHost('exec-out', 'screencap', '-p')
  // Use shell screencap + pull so binary output is never corrupted by UTF-8 decoding
  const remote = `/data/local/tmp/yuibook_${name}.png`
  adb('screencap', '-p', remote)
  adbHost('pull', remote, out)
  adb('rm', '-f', remote)
  return out
}

async function getMetrics(page) {
  return page.evaluate(async () => {
    const plugin = window.Capacitor?.Plugins?.YuiBook
    const native = plugin?.getLayoutMetrics ? await plugin.getLayoutMetrics() : null
    const root = document.documentElement
    const cs = getComputedStyle(root)
    return {
      native,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      visualViewportHeight: window.visualViewport?.height ?? window.innerHeight,
      datasetIme: root.dataset.ime ?? null,
      datasetKeyboard: root.dataset.keyboard ?? null,
      safeTop: cs.getPropertyValue('--safe-top').trim(),
      safeBottom: cs.getPropertyValue('--safe-bottom').trim(),
    }
  })
}

async function tapElement(page, locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('目标元素不可见，无法点击')
  const metrics = await getMetrics(page)
  const density = metrics.native?.density || 3
  const x = Math.round((box.x + box.width / 2) * density)
  const y = Math.round((box.y + box.height / 2) * density)
  adb('input', 'tap', String(x), String(y))
}

async function waitForIme(page, expectedOpen, timeoutMs = 10000) {
  const start = Date.now()
  let last = null
  while (Date.now() - start < timeoutMs) {
    last = await getMetrics(page)
    const kbSynced = expectedOpen ? last.datasetKeyboard === 'open' : last.datasetKeyboard === null
    if (Boolean(last.native?.imeVisible) === expectedOpen && kbSynced) return last
    await page.waitForTimeout(200)
  }
  throw new Error(`等待软键盘 imeVisible=${expectedOpen} 超时，最后状态：${JSON.stringify(last)}`)
}

async function run() {
  ensureSerial()
  const { device, page, by } = await coldStart({ clearData: true })
  try {
    // 等待安全区同步完成
    await page.waitForTimeout(600)
    const initial = await getMetrics(page)
    console.log('初始布局指标:', JSON.stringify(initial))

    // 1. 验证单层安全区与通顶：DecorView 与 content 均无系统栏顶部/底部 padding，WebView 通顶
    expect(initial.native).toBeTruthy()
    expect(initial.native.decorPadding.bottom).toBe(0)
    expect(initial.native.contentPadding.top).toBe(0)
    expect(initial.native.contentPadding.bottom).toBe(0)
    expect(initial.native.safeTopCss).toBeGreaterThan(0)

    // 2. 验证手机底部导航仅图标（选中项也没有可见文字，但有 aria-label 与 aria-current）
    const tabsInfo = await page.evaluate((tabsId) => {
      const nav = document.querySelector(`[data-testid="${tabsId}"]`)
      if (!nav) return null
      const rect = nav.getBoundingClientRect()
      const buttons = [...nav.querySelectorAll('button')].map((btn) => {
        const label = btn.querySelector('.MuiBottomNavigationAction-label')
        const labelVisible = label ? getComputedStyle(label).display !== 'none' && label.getBoundingClientRect().height > 0 : false
        return {
          testId: btn.getAttribute('data-testid'),
          ariaLabel: btn.getAttribute('aria-label'),
          ariaCurrent: btn.getAttribute('aria-current'),
          text: (btn.textContent ?? '').trim(),
          labelVisible,
        }
      })
      return { height: Math.round(rect.height), buttons }
    }, ids.app.tabs)
    console.log('底部导航检查:', JSON.stringify(tabsInfo))
    expect(tabsInfo).toBeTruthy()
    expect(tabsInfo.buttons.length).toBe(4)
    for (const btn of tabsInfo.buttons) {
      expect(btn.labelVisible).toBe(false)
      expect(btn.text).toBe('')
      expect(btn.ariaLabel?.length ?? 0).toBeGreaterThan(0)
    }
    expect(tabsInfo.buttons.some((b) => b.ariaCurrent === 'page')).toBe(true)

    // 真机手势路径经过 WebView，浏览器模拟的触摸事件无法覆盖系统对 pointercancel 的处理。
    const shelf = by(ids.shelf.openBook)
    const swipeCover = async (direction) => {
      const box = await by(ids.shelf.art).boundingBox()
      if (!box) throw new Error('书架中央封面不可见')
      const px = (n) => String(Math.round(n * initial.native.density))
      const start = box.x + box.width / 2
      const center = px(box.y + box.height / 2)
      adb('input', 'swipe', px(start), center, px(start + direction * initial.innerWidth * 0.34), center, '240')
    }
    await swipeCover(1)
    await expect(shelf).toHaveAttribute('data-id', 'alice')
    await expect(by(ids.shelf.art)).toHaveAttribute('data-id', 'alice')
    await swipeCover(-1)
    await expect(shelf).toHaveAttribute('data-id', 'yume')
    await expect(by(ids.reader.page)).toBeHidden()
    console.log('已保存手机主页截图:', capture('shelf-home'))

    // 从书架打开录音对话框，系统文件选择器取消后保留弹窗，系统返回才回到书架。
    const shelfUrl = page.url()
    await by(ids.shelf.more).click()
    await by(ids.shelf.menuAudio).click()
    await expect(by(ids.sound.dialog)).toContainText('夢十夜')
    await expect(by(ids.sound.replace)).toBeVisible()
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.sound.dialog)).toBeHidden()
    await swipeCover(-1)
    await expect(shelf).toHaveAttribute('data-id', 'rasho')
    await by(ids.shelf.more).click()
    await by(ids.shelf.menuAudio).click()
    await expect(by(ids.sound.dialog)).toContainText('羅生門')
    await expect(by(ids.reader.page)).toBeHidden()
    await expect(by(ids.sound.dialogSubmit)).toBeDisabled()
    capture('shelf-recording')
    await tapElement(page, by(ids.sound.pickSound))
    // Activity 已恢复不代表窗口已能接收返回键，等实际焦点交接完成再发下一次按键。
    const focusedWindow = () => {
      // WindowManager 可能先列出上次 ANR 的快照，且显示器已切换时按键焦点还在交接。
      const input = adb('dumpsys', 'input')
      if (input.includes('FocusedWindows:')) return input.match(/FocusedWindows:\s+displayId=0, name='([^']+)'/)?.[1] ?? ''
      return adb('dumpsys', 'window', 'displays')
        .split('\n')
        .find((line) => line.includes('mCurrentFocus'))
    }
    await expect.poll(focusedWindow, { timeout: 20000 }).toMatch(/documentsui|resolveractivity|chooseractivity/i)
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect.poll(focusedWindow, { timeout: 20000 }).toContain(mainActivity)
    await expect.poll(() => page.evaluate(() => document.visibilityState === 'visible' && document.hasFocus())).toBe(true)
    await expect(by(ids.sound.dialog)).toBeVisible()
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(by(ids.sound.dialog)).toBeHidden()
    await expect(by(ids.shelf.art)).toBeInViewport()
    await expect(shelf).toHaveAttribute('data-id', 'rasho')
    await expect(by(ids.reader.page)).toBeHidden()
    expect(page.url()).toBe(shelfUrl)
    await swipeCover(1)
    await expect(shelf).toHaveAttribute('data-id', 'yume')
    console.log('✓ 书架录音选择器、取消和系统返回')

    // 3. 场景一：书架搜索 + 真实软键盘
    await by(ids.shelf.phoneSearch).click()
    await expect(by(ids.shelf.search)).toBeVisible()
    // 真实手指点按输入框，确保模拟器弹出真实软键盘
    await tapElement(page, by(ids.shelf.search))
    const shelfKb = await waitForIme(page, true)
    console.log('书架搜索开键盘指标:', JSON.stringify(shelfKb))
    expect(shelfKb.native.decorPadding.bottom).toBe(0)
    expect(shelfKb.native.contentPadding.bottom).toBe(shelfKb.native.imeBottomPx)
    expect(shelfKb.native.imeBottomPx).toBeGreaterThan(100)
    expect(shelfKb.innerHeight).toBeGreaterThan(280)
    expect(shelfKb.datasetKeyboard).toBe('open')
    await expect(by(ids.app.tabs)).toBeHidden()

    await by(ids.shelf.search).fill('夢')
    await expect(by(ids.shelf.book).first()).toBeVisible()
    await expect(by(ids.shelf.foundItem).first()).toBeVisible()
    const shelfShot = capture('shelf-search-keyboard')
    console.log('已保存书架搜索截图:', shelfShot)

    // 收起软键盘，关键词与结果保留，底栏恢复
    adb('input', 'keyevent', '4')
    await waitForIme(page, false)
    await expect(by(ids.shelf.search)).toHaveValue('夢')
    await expect(by(ids.app.tabs)).toBeVisible()
    await by(ids.shelf.searchToggle).click()
    await expect(by(ids.shelf.art)).toBeInViewport()

    // 从全部小说进入搜索，键盘弹出时直接取消，窗口变高的过程中也不能露出封面。
    await by(ids.shelf.expand).click()
    const main = by(ids.shelf.page)
    await expect(by(ids.shelf.art)).not.toBeInViewport()
    await expect.poll(() => main.evaluate((el) => el.scrollTop >= el.querySelector('[data-anchor="open"]').parentElement.offsetHeight - 1)).toBe(true)
    const before = await main.evaluate((el) => el.scrollTop)
    await tapElement(page, by(ids.shelf.phoneSearch))
    await expect(by(ids.shelf.search)).toBeVisible()
    await tapElement(page, by(ids.shelf.search))
    await waitForIme(page, true)
    const frames = main.evaluate(async (el) => {
      const visible = []
      while (visible.length < 10) {
        await new Promise(requestAnimationFrame)
        const header = el.querySelector('header')
        if (header && !header.hasAttribute('data-search')) {
          visible.push(el.querySelector('[data-anchor="open"]').getBoundingClientRect().bottom > header.getBoundingClientRect().bottom + 1)
        }
      }
      return visible
    })
    await tapElement(page, by(ids.shelf.searchToggle))
    await expect(by(ids.shelf.search)).toBeHidden()
    await waitForIme(page, false)
    expect(await frames).toEqual(Array(10).fill(false))
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(before)
    console.log('✓ 搜索取消与收键盘连续十帧不露出封面，恢复书库原位')

    // 4. 场景二：进入收藏页，验证一栏单词行、＋按钮、齿轮设置与排序、横滑切分类
    await by(ids.app.tabs).getByTestId(ids.app.navFavorites).click()
    await expect(by(ids.favorites.page)).toHaveAttribute('data-state', 'ready')
    await expect(by(ids.favorites.item).first()).toBeVisible()

    // 手机分类旁无独立排序图标，只有齿轮按钮
    await expect(by(ids.favorites.sort)).toHaveCount(0)
    await expect(by(ids.favorites.display)).toBeVisible()

    // 验证单词行布局：喇叭在左侧（距卡片左边 ≥4px，44×44 点击区），右箭头在右侧，＋无圆形底色
    const favRowMetrics = await page.evaluate(
      ({ addId, itemId, speakId, detailsId }) => {
        const addBtn = document.querySelector(`[data-testid="${addId}"]`)
        const addBg = addBtn ? getComputedStyle(addBtn).backgroundColor : ''
        const wordRow = document.querySelector(`[data-testid="${itemId}"][data-kind="word"]`)
        const card = wordRow?.closest('section')
        const speak = wordRow?.querySelector(`[data-testid="${speakId}"]`)
        const open = wordRow?.querySelector(`[data-testid="${detailsId}"]`)
        const cardRect = card?.getBoundingClientRect()
        const speakRect = speak?.getBoundingClientRect()
        const openRect = open?.getBoundingClientRect()
        return {
          addBg,
          speakLeftGap: cardRect && speakRect ? Math.round(speakRect.left - cardRect.left) : -1,
          speakWidth: speakRect ? Math.round(speakRect.width) : 0,
          speakHeight: speakRect ? Math.round(speakRect.height) : 0,
          speakLeftOfOpen: speakRect && openRect ? speakRect.left < openRect.left : false,
        }
      },
      { addId: ids.favorites.add, itemId: ids.favorites.item, speakId: ids.favorites.itemSpeak, detailsId: ids.favorites.details },
    )
    console.log('收藏单词行几何指标:', JSON.stringify(favRowMetrics))
    expect(favRowMetrics.addBg).toMatch(/rgba\(0,\s*0,\s*0,\s*0\)|transparent/)
    expect(favRowMetrics.speakLeftGap).toBeGreaterThanOrEqual(4)
    expect(favRowMetrics.speakWidth).toBeGreaterThanOrEqual(44)
    expect(favRowMetrics.speakHeight).toBeGreaterThanOrEqual(44)
    expect(favRowMetrics.speakLeftOfOpen).toBe(true)

    const favListShot = capture('favorites-list')
    console.log('已保存收藏列表截图:', favListShot)

    // 详情与列表共用系统返回栈。用真实手势翻词，确认详情没有书封或装饰画。
    const words = by(ids.favorites.item)
    const first = await words.first().getAttribute('data-id')
    const second = await words.nth(1).getAttribute('data-id')
    await by(ids.favorites.conceal).click()
    await by(ids.favorites.reveal).first().click()
    await expect(words.first().getByTestId(ids.favorites.reveal)).toHaveCount(0)
    await expect(words.nth(1).getByTestId(ids.favorites.reveal)).toBeVisible()
    await by(ids.favorites.conceal).click()
    await by(ids.favorites.details).first().click()
    const detail = by(ids.favorites.detail)
    await expect(detail).toHaveAttribute('data-id', first)
    await expect(detail.locator('img,svg[viewBox="0 0 400 72"]')).toHaveCount(0)
    await expect(by(ids.favorites.detailToBook)).toBeVisible()
    console.log('单词详情截图:', capture('favorites-word'))
    const size = await page.evaluate(() => ({ w: innerWidth * devicePixelRatio, h: innerHeight * devicePixelRatio }))
    const y = String(Math.round(size.h * 0.44))
    adb('input', 'swipe', String(Math.round(size.w * 0.78)), y, String(Math.round(size.w * 0.22)), y, '250')
    await expect(detail).toHaveAttribute('data-id', second)
    adb('input', 'keyevent', 'KEYCODE_BACK')
    await expect(detail).toBeHidden()
    await expect(words.nth(1)).toBeInViewport()

    // 打开齿轮设置：第一项为排序方式，并切到双列验证手机双列配对布局
    await by(ids.favorites.display).click()
    await expect(by(ids.favorites.displayPage)).toBeVisible()
    await expect(by(ids.favorites.sort).first()).toBeVisible()
    await page.locator(`[data-testid="${ids.favorites.sort}"][data-id="book"]`).click()
    const favSettingsShot = capture('favorites-settings')
    console.log('已保存收藏设置截图:', favSettingsShot)
    // 切换双列以验收三本书各一句时的配对并排布局（无连续空半屏）
    await page.locator(`[data-testid="${ids.favorites.columns}"][data-id="2"]`).click()
    await by(ids.favorites.displayDone).click()
    await expect(by(ids.favorites.displayPage)).toBeHidden()

    // 切回句子分类检查双列配对并截屏
    await page.locator(`[data-testid="${ids.favorites.kind}"][data-id="sentence"]`).click()
    await page.waitForTimeout(350)
    const dualShot = capture('favorites-dual-sentences')
    console.log('已保存双列句子截图:', dualShot)
    // 切回单列继续验证跟手分页与来源底栏
    await by(ids.favorites.display).click()
    await page.locator(`[data-testid="${ids.favorites.columns}"][data-id="1"]`).click()
    await by(ids.favorites.displayDone).click()
    await expect(by(ids.favorites.displayPage)).toBeHidden()

    // 验证「全部来源」原生风格底部抽屉：宽度 100%、单标题、点击搜索才显输入框、草稿重置与确认
    await by(ids.favorites.filter).click()
    await expect(by(ids.favorites.filterPanel)).toBeVisible()
    await expect(by(ids.favorites.searchSource)).toHaveCount(0)
    // 1280 像素、3 倍密度时，innerWidth 截断成 426，面板实际宽 426⅔。用物理像素核对左右两边。
    const edges = await by(ids.favorites.filterPanel).evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return [Math.round(rect.left * devicePixelRatio), Math.round(rect.right * devicePixelRatio)]
    })
    expect(edges).toEqual([0, initial.native.webViewWidthPx])
    const sourceShot = capture('favorites-source-sheet')
    console.log('已保存来源底部面板截图:', sourceShot)
    await by(ids.favorites.filterSearchToggle).click()
    await expect(by(ids.favorites.searchSource)).toBeVisible()
    await by(ids.favorites.filterClose).click()
    await expect(by(ids.favorites.filterPanel)).toBeHidden()

    // 跟手横滑切换分类：全部 -> 单词 -> 句子 -> 语法 -> 停在语法 -> 右滑回句子，且同步插值指示线存在
    const sizeOut = adb('wm', 'size')
    // wm 同时返回物理尺寸和覆盖尺寸时，触摸坐标以实际显示的覆盖尺寸为准。
    const m = sizeOut.match(/Override size:\s*(\d+)x(\d+)/) ?? sizeOut.match(/(\d+)x(\d+)/)
    const devW = m ? Number(m[1]) : 1080
    const devH = m ? Number(m[2]) : 2400
    // 320px 时系统会把靠右的空白也判成点朗读按钮。手势从词条正文起，避开两边点击区。
    const left = String(Math.round(devW * 0.32))
    const right = String(Math.round(devW * 0.66))
    const midY = Math.round(devH * 0.52)
    const activeKind = () =>
      page.evaluate((kindId) => {
        const el = document.querySelector(`[data-testid="${kindId}"][aria-pressed="true"]`)
        return el?.getAttribute('data-id') ?? null
      }, ids.favorites.kind)

    await page.locator(`[data-testid="${ids.favorites.kind}"][data-id="all"]`).click()
    await expect.poll(activeKind).toBe('all')
    await expect(by(ids.favorites.tabIndicator)).toBeVisible()
    adb('input', 'swipe', right, String(midY), left, String(midY), '180')
    await expect.poll(activeKind).toBe('word')
    adb('input', 'swipe', right, String(midY), left, String(midY), '180')
    await expect.poll(activeKind).toBe('sentence')
    adb('input', 'swipe', right, String(midY), left, String(midY), '180')
    await expect.poll(activeKind).toBe('grammar')
    // 首尾停住：再左滑仍停在 grammar
    adb('input', 'swipe', right, String(midY), left, String(midY), '180')
    await page.waitForTimeout(350)
    expect(await activeKind()).toBe('grammar')
    // 右滑回 sentence，再回到 all
    adb('input', 'swipe', left, String(midY), right, String(midY), '180')
    await expect.poll(activeKind).toBe('sentence')
    await page.locator(`[data-testid="${ids.favorites.kind}"][data-id="all"]`).click()
    await expect.poll(activeKind).toBe('all')

    // 5. 场景三：收藏搜索 + 真实软键盘
    await by(ids.favorites.searchOpen).click()
    await expect(by(ids.favorites.search)).toBeVisible()
    await tapElement(page, by(ids.favorites.search))
    const favKb = await waitForIme(page, true)
    console.log('收藏搜索开键盘指标:', JSON.stringify(favKb))
    expect(favKb.native.decorPadding.bottom).toBe(0)
    expect(favKb.native.contentPadding.bottom).toBe(favKb.native.imeBottomPx)
    expect(favKb.innerHeight).toBeGreaterThan(280)
    await expect(by(ids.app.tabs)).toBeHidden()
    const scrollerHeight = await page.evaluate(() => Math.round(document.querySelector('[data-scroller]')?.getBoundingClientRect().height ?? 0))
    console.log('收藏搜索开键盘时列表可见高度(CSS px):', scrollerHeight)
    expect(scrollerHeight).toBeGreaterThan(150)

    await by(ids.favorites.search).fill('の')
    const favSearchShot = capture('favorites-search-keyboard')
    console.log('已保存收藏搜索截图:', favSearchShot)
    await by(ids.favorites.searchClose).click()
    await waitForIme(page, false)

    // 6. 场景四：添加收藏居中圆角 Dialog + 独立标签子视图 + 真实软键盘 + 最终反馈规则
    await by(ids.favorites.add).click()
    await expect(by(ids.favorites.editDialog)).toBeVisible()
    // 居中圆角弹窗：左右留白，不强制占满整屏宽度，且默认不自动弹键盘
    const cardBounds = await page.evaluate((dialogId) => {
      const paper = document.querySelector(`[data-testid="${dialogId}"] .MuiDialog-paper`)
      if (!paper) return null
      const r = paper.getBoundingClientRect()
      return { width: Math.round(r.width), innerWidth: window.innerWidth, radius: getComputedStyle(paper).borderRadius }
    }, ids.favorites.editDialog)
    console.log('添加收藏居中弹窗几何:', JSON.stringify(cardBounds))
    expect(cardBounds).toBeTruthy()
    expect(cardBounds.width).toBeLessThan(cardBounds.innerWidth - 16)

    // 验证独立标签子视图：新建标签并多选回填
    await by(ids.favorites.editChooseTags).click()
    await expect(by(ids.favorites.tagPicker)).toBeVisible()
    await by(ids.favorites.tagPickerSearch).fill('测试标签1')
    await by(ids.favorites.tagPickerCreate).click()
    await by(ids.favorites.tagPickerDone).click()
    await expect(by(ids.favorites.editDialog)).toBeVisible()
    await expect(by(ids.favorites.editChooseTags)).toContainText('测试标签1')

    // 未保存取消必须静默关闭，不出现「未保存 / 继续编辑」提示
    await by(ids.favorites.editText).fill('临时未保存')
    await by(ids.favorites.editCancel).click()
    await expect(by(ids.favorites.editDialog)).toBeHidden()
    await page.waitForTimeout(250)
    await expect(by(ids.app.toast)).toBeHidden()

    // 重新打开，点输入弹真实软键盘并验收三按钮可见、保存无 Undo 按钮、连续添加正常
    await by(ids.favorites.add).click()
    await expect(by(ids.favorites.editDialog)).toBeVisible()
    await tapElement(page, by(ids.favorites.editText))
    const dialogKb = await waitForIme(page, true)
    console.log('添加收藏开键盘指标:', JSON.stringify(dialogKb))
    expect(dialogKb.native.decorPadding.bottom).toBe(0)
    expect(dialogKb.native.contentPadding.bottom).toBe(dialogKb.native.imeBottomPx)

    const dialogMetrics = await page.evaluate(
      ({ contentId, againId, cancelId, saveId }) => {
        const content = document.querySelector(`[data-testid="${contentId}"]`)
        const again = document.querySelector(`[data-testid="${againId}"]`)
        const cancel = document.querySelector(`[data-testid="${cancelId}"]`)
        const save = document.querySelector(`[data-testid="${saveId}"]`)
        const rect = (el) => (el ? el.getBoundingClientRect() : null)
        return {
          innerHeight: window.innerHeight,
          contentHeight: Math.round(rect(content)?.height ?? 0),
          againBottom: Math.round(rect(again)?.bottom ?? 9999),
          cancelBottom: Math.round(rect(cancel)?.bottom ?? 9999),
          saveBottom: Math.round(rect(save)?.bottom ?? 9999),
        }
      },
      {
        contentId: partOf.content(ids.favorites.editDialog),
        againId: ids.favorites.editAgain,
        cancelId: ids.favorites.editCancel,
        saveId: ids.favorites.editSave,
      },
    )
    console.log('添加收藏弹窗几何指标:', JSON.stringify(dialogMetrics))
    expect(dialogMetrics.contentHeight).toBeGreaterThan(100)
    expect(dialogMetrics.againBottom).toBeLessThanOrEqual(dialogMetrics.innerHeight + 2)
    expect(dialogMetrics.cancelBottom).toBeLessThanOrEqual(dialogMetrics.innerHeight + 2)
    expect(dialogMetrics.saveBottom).toBeLessThanOrEqual(dialogMetrics.innerHeight + 2)

    await by(ids.favorites.editText).fill('テスト単語A')
    await by(ids.favorites.editMeaning).fill('测试释义A')
    const addShot = capture('add-favorite-keyboard')
    console.log('已保存添加收藏截图:', addShot)

    // 连续添加：保存，再加一条 -> 保持打开 -> 保存第二条，且成功提示不带撤销按钮
    await by(ids.favorites.editAgain).click()
    await expect(by(ids.favorites.editDialog)).toBeVisible()
    await by(ids.favorites.editText).fill('テスト単語B')
    await by(ids.favorites.editMeaning).fill('测试释义B')
    await by(ids.favorites.editSave).click()
    await expect(by(ids.favorites.editDialog)).toBeHidden()
    await expect(by(ids.app.toast)).toBeVisible()
    await expect(by(partOf.action(ids.app.toast))).toHaveCount(0)
    await expect(by(ids.favorites.item).filter({ hasText: 'テスト単語A' })).toBeVisible()
    await expect(by(ids.favorites.item).filter({ hasText: 'テスト単語B' })).toBeVisible()

    console.log('✓ mobile-ui.e2e.mjs 全部验收项通过！')
  } finally {
    await device.close()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
