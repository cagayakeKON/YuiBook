import { contentSecurityPolicy } from '@yuibook/web/vite.config.ts'
import { goOn, interruptRetry, stuck } from '../../fakes/worker.ts'
import { english, novel, pdfFile } from '../../files/pdf.ts'
import { file } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

test.describe('正式版 CSP 下导入', () => {
  test.use({ serviceWorkers: 'block' })
  for (const [name, book, sentence, expected] of [
    ['日语 EPUB', file(), 'c002-0002', '平塚先生が雪を見た。'],
    ['日语 TXT', { name: '雨.txt', mimeType: 'text/plain', buffer: Buffer.from('雨が降っている。') }, 'c001-0001', '雨が降っている。'],
    ['英语 TXT', { name: 'Rain.txt', mimeType: 'text/plain', buffer: Buffer.from('It is raining.') }, 'c001-0001', 'It is raining.'],
    ['日语竖排 PDF', pdfFile(novel()), 'c001-0002', '平塚先生が雪を見た。'],
    ['英语 PDF', pdfFile(english()), 'c001-0002', 'The old man by the window had an extraordinary hat, which he held on his knees as though it were a sleeping cat.'],
  ] as const) {
    test(name, async ({ app, context, baseURL }) => {
      // 仅有页面的 meta 限制不到 Worker 内部。和部署时一样，给线程脚本本身也发响应头。
      const policy = `${contentSecurityPolicy(false)}; frame-ancestors 'none'`
      const origin = new URL(baseURL ?? '').origin
      let worker = false
      await context.route(
        (url) => url.origin === origin && (url.pathname === '/' || /^\/assets\/book-[\w-]+\.js$/.test(url.pathname)),
        async (route) => {
          const response = await route.fetch()
          if (route.request().url().includes('/assets/')) worker = true
          await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } })
        },
      )
      await app.start()
      await app.openImport.click()
      await app.importing.file.setInputFiles(book)
      await expect(app.importing.chapters).toBeVisible()
      expect(worker).toBe(true)
      await app.importing.submit.click()
      await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
      expect(await app.reader.plain(sentence)).toBe(expected)
      if (name.startsWith('日语')) await expect(app.reader.sentence(sentence).locator('rt').first()).toBeAttached()
    })
  }
})

test.describe('导入失败后重试', () => {
  test.use({ serviceWorkers: 'block' })
  test('在线预览线程故障可以重读，分句时取消后再打开仍能用原稿导入', async ({ app, page }) => {
    await page.addInitScript(() => {
      const post = Worker.prototype.postMessage
      let opens = 0
      let plans = 0
      Worker.prototype.postMessage = function (this: Worker, message: { name?: string }, ...rest: []) {
        if (message?.name === 'open' && ++opens === 1) return queueMicrotask(() => this.dispatchEvent(new Event('error')))
        if (message?.name === 'plan' && ++plans === 1) return
        post.call(this, message, ...rest)
      }
    })
    await app.start()
    await app.openImport.click()
    const f = app.importing
    await f.file.setInputFiles({ name: 'Rain.txt', mimeType: 'text/plain', buffer: Buffer.from('It is raining.') })
    await expect(f.status).toHaveText(text('import', 'problem.worker'))
    await f.retryFile.click()
    await expect(f.chapters).toBeVisible()
    await f.title.fill('Another title')
    await f.submit.click()
    await expect(f.status).toHaveText(text('import', 'starting'))
    await f.cancel.click()
    await expect(f.dialog).toBeHidden()
    await app.openImport.click()
    await expect(f.title).toHaveValue('Another title')
    await f.submit.click()
    await expect(app.reader.sentence('c001-0001')).toHaveText('It is raining.')
  })
  test('词典损坏和线程关闭分别提示，重试保留预览和选择，只导入一本', async ({ app, context, page }) => {
    // 只破坏第一次下载。后续用真的词典，另模拟一次线程退出。
    await context.route('**/dict/ipadic-*.zip', (route) => route.fulfill({ status: 200, body: 'invalid zip' }), { times: 1 })
    await interruptRetry(page)
    await app.start()
    await app.openImport.click()
    const f = app.importing
    await f.file.setInputFiles(file())
    await expect(f.chapters).toBeVisible()
    await f.title.fill('改过的书名')
    await f.author.fill('改过的作者')
    await f.explanation.click()
    await f.explanationOption('en').click()
    for (const code of ['dictionary', 'worker']) {
      await f.submit.click()
      await expect(f.status).toHaveText(text('import', `problem.${code}`))
      await expect(f.opening).toContainText('平塚先生が雪を見た。')
      await expect(f.title).toHaveValue('改过的书名')
      await expect(f.author).toHaveValue('改过的作者')
      await expect(f.explanation).toHaveText('English')
      await expect(f.language('ja')).toHaveAttribute('aria-pressed', 'true')
    }
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    expect(await app.reader.plain('c002-0002')).toBe('平塚先生が雪を見た。')
    const logs = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('yuibook.diagnostics') && k.endsWith('/guest'))
      return JSON.parse(localStorage.getItem(key ?? '') ?? '[]') as { area: string; code: string }[]
    })
    expect(logs.filter((line) => line.area === 'worker').map((line) => line.code)).toEqual(['import.dictionary', 'worker.closed'])
    expect(logs.filter((line) => line.code === 'book.add')).toHaveLength(1)
    expect(logs.filter((line) => line.code === 'import.done')).toHaveLength(1)
    expect(JSON.stringify(logs)).not.toMatch(/改过的|平塚先生|rain\.epub|invalid zip/)
  })

  test.describe('英文界面', () => {
    test.use({ locale: 'en-US', colorScheme: 'dark' })
    test('普通写入错误不报空间不足，只有配额超限才提示清理空间，两次都能重试', async ({ app, page }) => {
      await page.addInitScript(() => {
        const put = IDBObjectStore.prototype.put
        const errors = ['ReadOnlyError', 'QuotaExceededError']
        IDBObjectStore.prototype.put = function (value, key) {
          if (value?.path?.endsWith('/source') && errors.length) throw new DOMException('private', errors.shift())
          return put.call(this, value, key)
        }
      })
      await app.start()
      await app.openImport.click()
      const f = app.importing
      await f.file.setInputFiles({ name: 'Rain.txt', mimeType: 'text/plain', buffer: Buffer.from('It is raining.') })
      await expect(f.chapters).toBeVisible()
      for (const code of ['storage', 'quota']) {
        await f.submit.click()
        await expect(f.status).toHaveText(text('import', `problem.${code}`, {}, 'en'))
        await expect(f.title).toHaveValue('Rain')
      }
      await f.submit.click()
      await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    })
  })
})

async function importBook(app: App, book = file()) {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(book)
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  return app.reader
}

test.describe('导入 EPUB', () => {
  test('先看到书名、语言和章节；导入后从目录换章，插图能放大', async ({ app, page, browserName }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.file.setInputFiles(file())
    await expect(app.importing.title).toHaveValue('雨の本')
    await expect(app.importing.explanation).toHaveText('简体中文')
    await app.importing.explanation.click()
    await app.importing.explanationOption('en').click()
    await expect(app.importing.author).toHaveValue('某人')
    await expect(app.importing.language('ja')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.importing.chapters).toContainText('二　雨の夜')
    await expect(app.importing.opening).toContainText('平塚先生が雪を見た。')
    await app.importing.submit.click()

    // 从正文第一章开始，彩页放在目录最后
    const { reader } = app
    await expect(reader.text).toHaveAttribute('data-id', 'c002')
    await reader.goTo('c003')
    await expect.poll(() => reader.plain('c003-0001')).toBe('二　雨の夜')
    await reader.picture.open.scrollIntoViewIfNeeded()
    await reader.picture.open.click()
    await expect(reader.picture.dialog).toBeVisible()
    const preview = reader.picture.dialog.getByRole('img')
    const width = await preview.evaluate((el) => el.getBoundingClientRect().width)
    await reader.picture.zoom.click()
    await expect.poll(() => preview.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(width * 1.9)
    await reader.picture.zoom.click()
    await expect.poll(() => preview.evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(width)
    if (browserName === 'chromium') {
      const session = await page.context().newCDPSession(page)
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', gap: number) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: gap
            ? [
                { x: 195 - gap, y: 410, id: 1 },
                { x: 195 + gap, y: 410, id: 2 },
              ]
            : [],
        })
      await touch('touchStart', 35)
      await touch('touchMove', 90)
      await touch('touchEnd', 0)
      await session.detach()
      await expect.poll(() => preview.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(width * 1.8)
    }
    await reader.picture.close.click()
    await expect(reader.picture.dialog).toBeHidden()

    await app.reopen()
    await expect(reader.text).toHaveAttribute('data-id', 'c003')
    await reader.showHeader()
    await reader.back.click()
    await expect(app.shelf.openBook).toContainText('二　雨の夜')
  })
  test('注音默认全部标，也可以不显示', async ({ app }) => {
    const reader = await importBook(app)
    const ruby = () => reader.sentence('c002-0002').locator('rt').allTextContents()
    // 平塚是原书印的，其余是词典给的
    const all = ['ひらつか', 'せんせい', 'ゆき', 'み']
    await expect.poll(ruby).toEqual(all)
    await reader.openSettings()
    await expect(reader.settings.ruby).toBeChecked()
    await reader.settings.ruby.click()
    await expect.poll(ruby).toEqual([])
    // 不显示的时候，原文一个字也不变
    await expect(reader.sentence('c002-0002')).toHaveText('平塚先生が雪を見た。')
    await reader.settings.ruby.click()
    await expect.poll(ruby).toEqual(all)
  })
  test('翻页时点开一句，也能一直滚到章末和章首；收起来还在那一页', async ({ app }) => {
    const reader = await importBook(app)
    await reader.turnBy('pages')
    await reader.goTo('c003')
    for (let i = 0; i < 2; i++) await reader.page.keyboard.press('ArrowRight')
    const page = await reader.folio.textContent()
    const id = await reader.firstInView()
    await reader.openQuietly(id)
    await expect(reader.analysis).toHaveAttribute('data-id', id)

    if ((await reader.root.getAttribute('data-layout')) === 'scroll') {
      for (const by of [500, -500])
        await expect
          .poll(async () =>
            reader.scroller.evaluate((el, y) => {
              el.scrollBy(0, y)
              return y < 0 ? el.scrollTop <= 1 : el.scrollTop + el.clientHeight >= el.scrollHeight - 1
            }, by),
          )
          .toBe(true)
      await expect(reader.text).toHaveAttribute('data-id', 'c003')
      await reader.page.keyboard.press('Escape')
    } else await reader.close.click()

    await expect(reader.analysis).toBeHidden()
    await expect(reader.folio).toHaveText(page ?? '')
    await expect(reader.sentence(id)).toBeInViewport()
  })
  test('滚动边界短拉回弹，松手跨章，滚轮和按键分别处理', async ({ app, page }) => {
    const reader = await importBook(app)
    await reader.turnBy('scroll')
    await reader.goTo('c003')
    const hint = reader.chapterPull
    const edge = async (bottom: boolean) =>
      expect
        .poll(() =>
          reader.scroller.evaluate((el, end) => {
            el.scrollTop = end ? el.scrollHeight : 0
            return end ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : el.scrollTop <= 1
          }, bottom),
        )
        .toBe(true)
    const touch = async (type: string, y: number) =>
      reader.scroller.evaluate(
        (el, { type, y }) => {
          const e = new Event(type, { bubbles: true })
          const point = { clientX: 100, clientY: y }
          Object.assign(e, { touches: type === 'touchend' ? [] : [point], changedTouches: [point] })
          el.dispatchEvent(e)
        },
        { type, y },
      )
    // 从正文中间滚到底部，属于同一串滚轮事件的尾段不能触发切章。
    await reader.scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight / 2
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
      el.scrollTop = el.scrollHeight
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
    })
    await expect(hint).toBeHidden()
    await edge(true)
    await touch('touchstart', 300)
    await touch('touchmove', 275)
    await expect(hint).toBeHidden()
    await touch('touchmove', 265)
    await expect(hint).toBeVisible()
    await expect(hint).toHaveAttribute('data-edge', 'next')
    await touch('touchmove', 200)
    await expect(hint).not.toHaveAttribute('data-ready', '')
    await touch('touchend', 200)
    await expect(hint).toBeHidden()
    await expect(reader.text).toHaveAttribute('data-id', 'c003')
    await touch('touchstart', 300)
    await touch('touchmove', 160)
    await expect(hint).toHaveAttribute('data-ready', '')
    await touch('touchend', 160)
    await expect(reader.text).toHaveAttribute('data-id', 'c004')
    await edge(true)
    await touch('touchstart', 300)
    await touch('touchmove', 150)
    await expect(hint).toBeHidden()
    await touch('touchend', 150)
    await expect(reader.text).toHaveAttribute('data-id', 'c004')
    await edge(false)
    await touch('touchstart', 200)
    await touch('touchmove', 300)
    await expect(hint).toHaveAttribute('data-edge', 'previous')
    await expect(hint).not.toHaveAttribute('data-ready', '')
    await touch('touchmove', 350)
    await expect(hint).toHaveAttribute('data-ready', '')
    await touch('touchmove', 330)
    await expect(hint).not.toHaveAttribute('data-ready', '')
    await touch('touchmove', 350)
    await touch('touchend', 330)
    await expect(reader.text).toHaveAttribute('data-id', 'c004')
    await touch('touchstart', 200)
    await touch('touchmove', 350)
    await touch('touchend', 350)
    await expect(reader.text).toHaveAttribute('data-id', 'c003')
    await expect.poll(() => reader.scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2)
    await reader.scroller.dispatchEvent('wheel', { deltaY: 120 })
    await expect(reader.text).toHaveAttribute('data-id', 'c004')
    await edge(false)
    await page.keyboard.press('PageUp')
    await expect(reader.text).toHaveAttribute('data-id', 'c003')
    await expect(hint).toBeHidden()
  })
  test('往回翻到上一章停在它的最后一页，再往后翻是下一章的开头', async ({ app, page }) => {
    const reader = await importBook(app)
    await reader.turnBy('pages')
    // 几章的页数不一样。拿错了页数，就会停在中间，或者翻到空的地方
    for (const [chapter, before] of [
      ['c004', 'c003'],
      ['c003', 'c002'],
    ] as const) {
      await reader.goTo(chapter)
      await expect(reader.sentence(`${chapter}-0001`).first()).toBeInViewport()
      await page.keyboard.press('ArrowLeft')
      await expect(reader.text).toHaveAttribute('data-id', before)
      await expect.poll(async () => /(\d+) \/ (\d+)/.exec((await reader.folio.textContent()) ?? '')?.slice(1)).toEqual([expect.any(String), expect.any(String)])
      const [at, count] = /(\d+) \/ (\d+)/.exec((await reader.folio.textContent()) ?? '')?.slice(1) ?? []
      expect(at).toBe(count)
      expect(await reader.firstInView()).toContain(before)
      await page.keyboard.press('ArrowRight')
      await expect(reader.text).toHaveAttribute('data-id', chapter)
      await expect(reader.sentence(`${chapter}-0001`).first()).toBeInViewport()
    }
  })
  test('点一句，词典切好的词和读音都在', async ({ app }) => {
    const reader = await importBook(app)
    await reader.seeDetails('c002-0002', 0)
    await expect(reader.analysis).toContainText('ひらつか')
    await expect(reader.analysis).toContainText('せんせい')
  })
  test('还没有翻到的章里的字也找得到，点了就过去', async ({ app }) => {
    const reader = await importBook(app)
    await reader.openFind()
    await reader.find.input.fill('猫が')
    await reader.find.items.click()
    await expect(reader.text).toHaveAttribute('data-id', 'c004')
    await expect(reader.sentence('c004-0082').first()).toBeInViewport()
    await expect(reader.sentence('c004-0082').first()).toContainText('猫')
  })
  test('做到一半关掉，再打开接着做', async ({ app, page }) => {
    // 第二章开始就卡住，像是刚好在这时关掉了
    await stuck(page)
    const reader = await importBook(app)
    await reader.contents.open.click()
    await expect(reader.contents.item('c002')).toHaveAttribute('data-state', 'ready')
    await expect(reader.contents.item('c003')).toHaveAttribute('data-state', 'waiting')
    await reader.contents.item('c003').click()
    await expect(reader.preparing).toHaveAttribute('data-state', 'loading')

    await goOn(page)
    await app.reopen()
    await reader.goTo('c004')
    await expect.poll(() => reader.plain('c004-0001')).toBe('三　猫')
    await reader.back.click()
    await expect(app.shelf.openBook).toBeVisible()
    await expect(app.shelf.importing).toHaveCount(0)
  })
  test('同一本再选一次，可以打开已有的，也可以再导入一本', async ({ app }) => {
    const reader = await importBook(app)
    const first = page(app)
    await reader.back.click()
    await app.openImport.click()
    await app.importing.file.setInputFiles(file())
    await expect(app.importing.chapters).toBeVisible()
    await app.importing.submit.click()
    await app.importing.openExisting.click()
    await expect(reader.root).toHaveAttribute('data-state', 'ready')
    expect(page(app)).toBe(first)

    await reader.back.click()
    await app.openImport.click()
    await app.importing.file.setInputFiles(file())
    await expect(app.importing.chapters).toBeVisible()
    await app.importing.submit.click()
    await app.importing.again.click()
    await expect.poll(() => page(app)).toBe(`${first}-2`)
  })
  test('不是书的文件说清楚原因，书架上不多出东西', async ({ app }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.file.setInputFiles(file(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), 'bad.epub'))
    await expect(app.importing.status).toHaveText(text('import', 'problem.broken'))
    await app.importing.cancel.click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
  })
})
const page = (app: App) => new URL(app.page.url()).pathname

test('按文件内容读取，损坏保留文件名，可换成同名纯文本', async ({ app }) => {
  await app.start()
  await app.openImport.click()
  const f = app.importing
  await f.file.setInputFiles({ name: 'fault.epub', mimeType: 'application/epub+zip', buffer: Buffer.from([80, 75, 3, 4, 0, 3, 9, 1, 0, 1]) })
  await expect(f.status).toHaveAttribute('data-state', 'error')
  await expect(f.dialog).toContainText('fault.epub')
  await expect(f.submit).toBeDisabled()
  await f.file.setInputFiles({ name: 'test.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('2026') })
  await expect(f.dialog).toContainText(text('import', 'readAsText', { extension: '.epub' }))
  await expect(f.submit).toBeDisabled()
  await expect(f.dialog).toContainText(text('import', 'problem.language'))
  await f.language('en').click()
  await f.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
})

test.describe('导入文字', () => {
  test('粘贴一段文字，马上能读，回到书架也在', async ({ app }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.paste.click()
    // 什么都没填时按不了
    await expect(app.importing.submit).toBeDisabled()

    await app.importing.title.fill('雨の日')
    await app.importing.text.fill('雨が降っている。\n「傘はある？」と母が聞いた。')
    await app.importing.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    await app.reader.seeDetails('c001-0002', 0)
    await expect(app.reader.sentence('c001-0002')).toBeVisible()

    await app.reopen()
    await app.reader.back.click()
    await expect(app.shelf.root).toContainText('雨の日')
  })
  test('选一个 TXT 文件，书名自动填好', async ({ app }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.file.setInputFiles({ name: 'The Door.txt', mimeType: 'text/plain', buffer: Buffer.from('It was a dark night. Mr. Smith knocked.') })
    await expect(app.importing.title).toHaveValue('The Door')
    await app.importing.submit.click()
    // 英语，缩写后面不断句，所以是两句
    await expect(app.reader.sentence('c001-0002')).toHaveText('Mr. Smith knocked.')
    await expect(app.reader.sentence('c001-0003')).toHaveCount(0)
  })
  test('看不出语言时要自己选', async ({ app }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.paste.click()
    await app.importing.text.fill('2026')
    await expect(app.importing.submit).toBeDisabled()
    await expect(app.importing.dialog).toContainText(text('import', 'problem.language'))
    await app.importing.language('en').click()
    await app.importing.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  })
})
