import { readingPreview } from '../../../packages/languages/src/native.ts'
import { GOOD } from '../../fakes/services.ts'
import { expect, test, text } from '../test.ts'

test('设置在手机底栏第四位，平板仍用侧栏弹窗', async ({ app, page }) => {
  await app.start()
  await expect(app.settings.open).toHaveCount(1)
  if ((page.viewportSize()?.width ?? 0) >= 600) {
    await expect(app.tabs).toBeHidden()
    await app.settings.open.click()
    await expect(app.settings.dialog).toBeVisible()
    await expect(app.settings.page).toBeHidden()
    await app.settings.close.click()
    await expect(app.nav.shelf).toHaveAttribute('aria-current', 'page')
    return
  }

  const buttons = app.tabs.getByRole('button')
  const labels = ['shelf', 'favorites', 'lookup', 'settings']
  await expect(buttons).toHaveText(labels.map((key) => text('common', `nav.${key}`)))
  await expect(app.nav.settings).toHaveAccessibleName(text('common', 'nav.settings'))
  await page.setViewportSize({ width: 360, height: 800 })
  await app.nav.settings.click()
  await expect(app.settings.page).toBeVisible()
  await expect(app.settings.dialog).toBeHidden()
  await expect(app.settings.close).toBeHidden()
  await expect(app.settings.back).toBeHidden()
  await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
  await expect(app.settings.preview).toBeVisible()
  await app.settings.language.click()
  await app.settings.languageOption('en').click()
  await expect(buttons).toHaveText(labels.map((key) => text('common', `nav.${key}`, {}, 'en')))
  const sizes = await buttons.evaluateAll((els) =>
    els.map((el) => {
      const { left, right, width, height } = el.getBoundingClientRect()
      return { left, right, width, height, fits: [...el.children].every((child) => child.scrollWidth <= child.clientWidth) }
    }),
  )
  for (const size of sizes) {
    expect(size.width).toBeCloseTo(sizes[0]?.width ?? 0, 0)
    expect(size.height).toBeGreaterThanOrEqual(44)
    expect(size.left).toBeGreaterThanOrEqual(0)
    expect(size.right).toBeLessThanOrEqual(360)
    expect(size.fits).toBe(true)
  }
  await app.nav.settings.click()
  await expect(app.settings.preview).toBeVisible()
  await app.settings.section('diagnostics').click()
  await app.nav.lookup.click()
  await expect(app.lookup.root).toBeVisible()
  await expect(app.settings.root).toBeHidden()
  await app.nav.settings.click()
  await expect(app.settings.section('account')).toBeVisible()

  // 窗口重新变宽时接着用原有设置弹窗，关闭后回书架。
  await app.settings.section('diagnostics').click()
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(app.tabs).toBeHidden()
  await expect(app.settings.dialog).toBeVisible()
  await expect(app.settings.section('look')).toBeVisible()
  await app.settings.close.click()
  await expect(app.settings.root).toBeHidden()
  await expect(app.shelf.root).toBeVisible()
})

test('手机从收藏进入设置，返回逐层退出，再点设置直接回到分类', async ({ app, page, services }) => {
  void services
  if ((page.viewportSize()?.width ?? 0) >= 600) return
  await app.start('/favorites')
  await app.settings.go('models')
  await (await app.settings.revealModel('hear')).click()
  await expect(app.settings.sheet).toBeVisible()
  await page.goBack()
  await expect(app.settings.sheet).toBeHidden()
  await expect(app.settings.model('hear')).toBeVisible()
  await page.goBack()
  await expect(app.settings.section('models')).toBeVisible()
  await page.goBack()
  await expect(app.favorites.root).toBeVisible()
  await app.settings.go('models')
  await (await app.settings.revealModel('text')).click()
  await expect(app.settings.back).toBeFocused()
  await app.nav.settings.click()
  await expect(app.settings.section('models')).toBeVisible()
  await app.nav.shelf.click()
  await app.shelf.read.click()
  await expect(app.reader.root).toBeVisible()
  await expect(app.tabs).toBeHidden()
})

test('换成英语，整个界面都换；关掉再打开还是英语，再换回中文', async ({ app, page }) => {
  await app.start()
  await expect(app.nav.shelf).toContainText(text('common', 'nav.shelf'))
  await app.settings.go('look')
  await app.settings.language.click()
  await app.settings.languageOption('en').click()
  await app.settings.dismiss()

  await expect(app.nav.shelf).toContainText(text('common', 'nav.shelf', {}, 'en'))
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await app.reopen()
  await expect(app.nav.shelf).toContainText(text('common', 'nav.shelf', {}, 'en'))

  await app.settings.go('look')
  await app.settings.language.click()
  await app.settings.languageOption('zh-Hans').click()
  await expect(app.nav.shelf).toContainText(text('common', 'nav.shelf'))
})

test('解释语言预览随母语变化，不请求 AI', async ({ app, services }) => {
  await app.start()
  await app.settings.go('look')
  for (const code of ['en', 'ja', 'zh-Hans'] as const) {
    await app.settings.native.click()
    await app.settings.nativeOption(code).click()
    await expect(app.settings.preview).toContainText(readingPreview.meanings[code])
  }
  expect(services.urls).toEqual([])
})

test('选深色，关掉再打开还是深色；跟随系统时听系统的', async ({ app, page }) => {
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  await app.start()
  await app.settings.go('look')
  await app.settings.theme('dark').click()
  await app.settings.dismiss()
  expect(await scheme()).toBe('dark')
  await app.reopen()
  expect(await scheme()).toBe('dark')

  await app.settings.go('look')
  await app.settings.theme('system').click()
  expect(await scheme()).toBe('light dark')
})

test.describe('密钥', () => {
  test('不对的不存；对的连上以后看得到用了多少；关掉再打开还在；断开可以撤销', async ({ app, page, services }) => {
    await app.start()
    await app.settings.go('keys')
    const key = app.settings.key('openrouter')
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await key.enter.click()
    await expect(app.settings.typeKey).toBeFocused()
    await expect(app.settings.typeKey).toHaveAttribute('type', 'password')
    await expect(app.settings.createKey).toHaveAttribute('href', /^https:\/\/openrouter\.ai\//)
    await app.settings.typeKey.fill('sk-or-v1-wrong')
    await app.settings.connect.click()
    await expect(app.settings.keyStatus).toHaveText(text('settings', 'keys.problem.unknown', { service: 'OpenRouter' }))
    await expect(key.row).toHaveAttribute('data-state', 'none')

    await app.settings.typeKey.fill(` ${GOOD.openrouter} `)
    await app.settings.typeKey.press('Enter')
    await expect(key.row).toHaveAttribute('data-state', 'on')
    await expect(key.row).toContainText(text('settings', 'keys.tail', { tail: '3f9a' }))
    await expect(key.row).toContainText(text('settings', 'keys.used', { used: '1.32', limit: '10.00' }))

    services.limit = null
    await app.reopen()
    await app.settings.go('keys')
    await expect(key.row).toContainText(text('settings', 'keys.noLimit', { used: '1.32', service: 'OpenRouter' }))
    // 密钥不出现在画面、设置和地址里
    expect(await page.evaluate(() => document.body.innerHTML + JSON.stringify(localStorage))).not.toContain('made-up')
    expect(services.urls.join()).not.toContain('made-up')

    await key.disconnect.click()
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await app.undo.click()
    await expect(key.row).toHaveAttribute('data-state', 'on')
    await key.disconnect.click()
    await expect(key.row).toHaveAttribute('data-state', 'none')
    await app.reopen()
    await app.settings.go('keys')
    await expect(key.enter).toBeEnabled()
    await expect(key.row).toHaveAttribute('data-state', 'none')
  })
  test('Deepgram 单独一把，只说连上了', async ({ app, services }) => {
    await app.start()
    await app.settings.go('keys')
    const key = app.settings.key('deepgram')
    await key.enter.click()
    await app.settings.typeKey.fill(GOOD.deepgram)
    await app.settings.connect.click()
    await expect(key.row).toContainText(text('settings', 'keys.tail', { tail: '71c0' }))
    await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'none')
    expect(services.urls.every((u) => u.startsWith('https://api.deepgram.com/v1/listen'))).toBe(true)
  })
})

test.describe('模型', () => {
  test('四件事都有默认的；换一个，关掉再打开还是它；全部换回默认可以撤销', async ({ app, services }) => {
    await app.start()
    await app.settings.go('models')
    const { model, modelOption, modelReset, revealModel } = app.settings
    for (const use of ['text', 'speech', 'hear', 'decide'] as const) {
      const row = await revealModel(use)
      await expect(row).toHaveAttribute('data-model', /./)
      await expect(row).toContainText(text('settings', 'models.default'))
    }
    // 没有密钥，也没有点进去，就不去问
    expect(services.urls).toEqual([])
    await expect(modelReset).toHaveCount(0)

    await (await revealModel('text')).click()
    await expect(modelOption('google/gemini-4-hydrogen').getByRole('radio')).toBeChecked()
    await expect(modelOption('google/gemini-4-hydrogen')).toContainText(text('settings', 'models.cost.book', { dollars: '3.2' }))
    await modelOption('google/gemini-3.5-flash-lite').click()
    await app.settings.back.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    await (await revealModel('hear')).click()
    await modelOption('nova-2').click()

    await app.reopen()
    await app.settings.go('models')
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    await expect(await revealModel('hear')).toHaveAttribute('data-model', 'nova-2')
    await expect(await revealModel('speech')).toContainText(text('settings', 'models.default'))
    await modelReset.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-4-hydrogen')
    await app.undo.click()
    await expect(await revealModel('text')).toHaveAttribute('data-model', 'google/gemini-3.5-flash-lite')
    // 兼容 model 引用检查
    await expect(model('text')).toBeVisible()
  })
  test('连不上时还能选推荐的，再试一次就列出别的；用名字找；不合用的不列', async ({ app, services }) => {
    const { model, modelOption, modelOptions, modelSearch, modelCount, modelRetry } = app.settings
    services.down = true
    await app.start()
    await app.settings.go('models')
    await model('text').click()
    await expect(modelRetry).toBeVisible()
    await expect(modelOptions).toHaveCount(3)
    await modelSearch.fill('google/gemini-4-hydrogen')
    await expect(modelOptions).toHaveCount(1)
    await expect(modelOption('google/gemini-4-hydrogen').getByRole('radio')).toBeChecked()
    await modelSearch.clear()
    services.down = false
    await modelRetry.click()
    await expect(modelCount).toBeVisible()
    await expect(modelOption('maker/no-format')).toHaveCount(0)
    await expect(modelOption('maker/writer-1:batch')).toHaveCount(0)
    await modelSearch.fill('writer')
    await expect(modelOptions).toHaveCount(2)
    await expect(modelOption('maker/writer-1')).toContainText(text('settings', 'models.blind'))
    await modelOption('maker/writer-1').click()
    await modelSearch.fill('nothing like this')
    await expect(modelCount).toHaveText(text('settings', 'models.nothing'))
    await app.settings.back.click()
    await expect(model('text')).toContainText('Maker: Writer 1')

    // 没有网的时候也记得它叫什么
    services.down = true
    await app.reopen()
    await app.settings.go('models')
    await expect(model('text')).toContainText('Maker: Writer 1')
  })
  test('没有密钥时说一声，点了就去填；填好以后，选了的模型下线了会说', async ({ app, services }) => {
    const { modelOption, modelNotice, modelKeys, revealModel } = app.settings
    await app.start()
    await app.settings.go('models')
    if (await modelNotice.isVisible()) await expect(modelNotice).toContainText(text('settings', 'models.noKeys'))
    await (await revealModel('decide')).click()
    await modelOption('typesafe/jev-1.16').click()
    await app.settings.back.click()
    await modelKeys.click()
    await app.settings.key('openrouter').enter.click()
    await app.settings.typeKey.fill(GOOD.openrouter)
    await app.settings.connect.click()
    await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')

    services.gone.add('typesafe/jev-1.16')
    await app.reopen()
    await app.settings.go('models')
    if (await modelNotice.isVisible()) await expect(modelNotice).toContainText(text('settings', 'models.noKey', { service: 'Deepgram' }))
    await expect(await revealModel('decide')).toContainText(text('settings', 'models.gone'))
    await expect(await revealModel('text')).not.toContainText(text('settings', 'models.gone'))
  })
  test('按 Esc 逐层返回，弹窗可以关闭，手机停在设置首页', async ({ app, page }) => {
    await app.start()
    await app.settings.go('models')
    await (await app.settings.revealModel('hear')).click()
    if (await app.settings.sheet.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(app.settings.sheet).toBeHidden()
      await expect(app.settings.model('hear')).toBeVisible()
    } else {
      await expect(app.settings.back).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(app.settings.model('hear')).toBeVisible()
    }
    await page.keyboard.press('Escape')
    if (await app.settings.page.isVisible()) {
      await expect(app.settings.section('models')).toBeVisible()
      await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    } else {
      await expect(app.settings.dialog).toHaveCount(0)
    }
  })
})

test.describe('手机独立设置新界面', () => {
  test('AI 按用途折叠展开、系统朗读免密钥、共享密钥即时同步、关闭选型保留展开与位置', async ({ app, page, services }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    await app.start()
    await app.settings.go('models')

    // 默认展开“解释与查询”，另外两组收起
    await expect(app.settings.aiGroup('text')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.model('text')).toBeVisible()

    // 切到朗读，自动收起解释与查询；切到系统朗读隐藏模型与密钥，不发 AI 请求
    await app.settings.aiGroup('speech').click()
    await expect(app.settings.aiGroup('text')).toHaveAttribute('aria-expanded', 'false')
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('speech')).toBeVisible()
    await expect(app.settings.voice).toBeVisible()
    await app.settings.aiVoiceMode('system').click()
    await expect(app.settings.model('speech')).toHaveCount(0)
    await expect(app.settings.aiProvider('openrouter')).toHaveCount(0)
    await expect(app.settings.modelReset).toBeVisible()
    expect(services.urls).toEqual([])
    await app.settings.aiVoiceMode('ai').click()
    await expect(app.settings.model('speech')).toBeVisible()

    // 切到录音对齐，点语音识别打开紧凑底部面板，关闭后仍停在录音对齐组
    await app.settings.aiGroup('align').click()
    await expect(app.settings.aiGroup('speech')).toHaveAttribute('aria-expanded', 'false')
    await app.settings.model('hear').click()
    await expect(app.settings.sheet).toBeVisible()
    await app.settings.modelOption('nova-2').click()
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('hear')).toHaveAttribute('data-model', 'nova-2')

    // 点对齐判断进入完整选型页，返回后仍保持录音对齐展开
    await app.settings.model('decide').click()
    await expect(app.settings.modelSearch).toBeVisible()
    await app.settings.back.click()
    await expect(app.settings.aiGroup('align')).toHaveAttribute('aria-expanded', 'true')
    await expect(app.settings.model('decide')).toBeFocused()

    // 在 OpenRouter 密钥面板连接后，同属 OpenRouter 的所有入口和总计数一起刷新
    await app.settings.aiProvider('openrouter').click()
    await expect(app.settings.sheet).toBeVisible()
    await app.settings.typeKey.fill(GOOD.openrouter)
    await app.settings.connect.click()
    await expect(app.settings.sheet).toBeHidden()
    await expect(app.settings.aiProvider('openrouter')).toContainText(text('settings', 'phone.keys.connected'))
    await expect(app.settings.modelKeys).toContainText('1 / 2')
    await app.settings.aiGroup('text').click()
    await expect(app.settings.aiProvider('openrouter')).toContainText(text('settings', 'phone.keys.connected'))
    await app.settings.back.click()
    await expect(app.settings.section('models')).toContainText(text('settings', 'phone.keys.oneLinked'))
  })

  test('已存内容从首页直达，返回直接回首页，明确提示同步影响，播放条不遮挡底栏内容', async ({ app, page }) => {
    if ((page.viewportSize()?.width ?? 0) >= 600) return
    await app.start()
    await app.usage.pretend()
    // 播放示例录音后切到设置页，确认小播放条活动时完整避让
    await app.shelf.playPreview.click()
    await app.nav.settings.click()
    await expect(app.settings.page).toBeVisible()
    await expect(app.mini.bar).toBeVisible()
    // 滚动到底部确认最后一项完整避让迷你播放条
    await app.settings.section('diagnostics').scrollIntoViewIfNeeded()
    const [diagBox, miniBox] = await Promise.all([app.settings.section('diagnostics').boundingBox(), app.mini.bar.boundingBox()])
    if (diagBox && miniBox) expect(diagBox.y + diagBox.height).toBeLessThanOrEqual(miniBox.y + 1)

    await app.settings.section('stored').click()
    await expect(app.settings.page).toContainText(text('settings', 'phone.saved.syncNotice'))
    await expect(app.usage.rows).toHaveCount(5)
    await app.settings.back.click()
    await expect(app.settings.preview).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
  })

  test('手机与 iPad 分屏直接打开窄屏设置时都显示阅读预览', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await app.start('/settings')
    await expect(app.settings.preview).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
    await expect(app.settings.section('look')).toHaveCount(0)
  })
})

test.describe('桌面浏览器调整窗口', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', isMobile: false, hasTouch: false })

  test('设置与底栏在 600 像素同步切换，不需要刷新', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await app.start()
    await app.nav.settings.click()
    await expect(app.settings.preview).toBeVisible()
    await expect(app.settings.section('stored')).toBeVisible()
    await page.setViewportSize({ width: 600, height: 844 })
    await expect(app.tabs).toBeHidden()
    await expect(app.settings.dialog).toBeVisible()
    await expect(app.settings.section('look')).toBeVisible()
    await page.setViewportSize({ width: 599, height: 844 })
    await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    await expect(app.settings.dialog).toBeHidden()
    await expect(app.settings.preview).toBeVisible()
  })

  test('从侧栏打开设置后缩窄，保留当前分类，再放宽关闭仍回到原栏目', async ({ app, page }) => {
    await page.setViewportSize({ width: 1280, height: 850 })
    await app.start('/favorites')
    await app.settings.go('models')
    await expect(app.settings.model('text')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 850 })
    await expect(app.nav.settings).toHaveAttribute('aria-current', 'page')
    await expect(app.settings.aiGroup('text')).toBeVisible()
    await app.settings.back.click()
    await expect(app.settings.preview).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 850 })
    await expect(app.settings.dialog).toBeVisible()
    await app.settings.close.click()
    await expect(app.favorites.root).toBeVisible()
    await expect(app.settings.root).toBeHidden()
  })
})
