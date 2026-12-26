import { goOn, stuck } from '../../fakes/worker.ts'
import { file } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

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
  test('先看到书名、语言和章节；导入后从目录换章，插图能放大', async ({ app }) => {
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
      for (const [by, end] of [
        [500, reader.nextChapter],
        [-500, reader.previousChapter],
      ] as const)
        await expect
          .poll(async () => {
            await reader.scroller.evaluate((el, y) => el.scrollBy(0, y), by)
            return end.isVisible()
          })
          .toBe(true)
      await reader.page.keyboard.press('Escape')
    } else await reader.close.click()

    await expect(reader.analysis).toBeHidden()
    await expect(reader.folio).toHaveText(page ?? '')
    await expect(reader.sentence(id)).toBeInViewport()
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
  await expect(f.dialog).toContainText(text('import', 'readAsText'))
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
