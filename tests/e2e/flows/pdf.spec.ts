import { makePdf } from '@yuibook/importer/testing/pdf'
import { english, illustrated, novel, pdfFile, scan, troubled } from '../../files/pdf.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text, withoutTestId } from '../test.ts'

const MAPS = '**/assets/cmaps-*.zip'
const DECODERS = '**/assets/decoders-*.zip'
/** Windows 上的测试用 WebKit 没有 OffscreenCanvas，画不了插图和封面。真的 Safari 16.4 起有 */
const canDraw = (app: App) => app.page.evaluate(() => typeof OffscreenCanvas !== 'undefined')
async function choose(app: App, bytes: Uint8Array, name?: string) {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(pdfFile(bytes, name))
}
const path = (app: App) => new URL(app.page.url()).pathname

test.describe('导入 PDF', () => {
  test.use({ serviceWorkers: 'block' })
  test('竖排小说：预览、封面和章节，读完放上书架，查得到、换得了章', async ({ app }) => {
    await choose(app, novel())
    const f = app.importing
    await expect(f.title).toHaveValue('雨の駅')
    await expect(f.author).toHaveValue('某人')
    await expect(f.language('ja')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.chapters).toContainText('第一章　朝')
    await expect(f.chapters).toContainText('第二章　夜')
    await expect(f.opening).toContainText('平塚先生が雪を見た。')
    await expect(f.opening).not.toContainText('雨の駅')
    await expect(f.pdfNote).toContainText(text('import', 'pdf.contents'))
    // 封面那一页只有图，不当成问题
    await expect(f.pdfNotice).toBeHidden()
    // 画不了封面时换成用书名做的，不能卡住
    if (await canDraw(app)) await expect(f.dialog.locator('img')).toHaveAttribute('src', /^(?:blob|data):/)
    else await expect(f.dialog.locator('img')).toHaveCount(0)
    await f.submit.click()

    const { reader } = app
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    expect(await reader.plain('c002-0002')).toBe('平塚先生が雪を見た。')
    await reader.goTo('c003')
    await expect.poll(() => reader.plain('c003-0001')).toBe('第二章　夜')
    await app.reopen()
    await expect(reader.text).toHaveAttribute('data-id', 'c003')
    await reader.seeDetails('c003-0002', 0)
    await expect(reader.analysis).toContainText('駅')
  })

  test('插图放在两段中间，整页的自己占一页，点开能放大；少见的格式也画得出来', async ({ app }) => {
    await choose(app, illustrated())
    const f = app.importing
    await expect(f.chapters).toContainText('第四章　雪')
    const drawn = await canDraw(app)
    // 封面那一页、两张夹在段落中间的、一张整页的
    await expect(f.status).toContainText(drawn ? '4 张插图' : '0 张插图')
    await f.submit.click()
    const { reader } = app
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await reader.goTo('c004')
    await expect.poll(() => reader.plain('c004-0001')).toBe('第三章　絵')
    const order = () => reader.text.locator('[data-id^="c004-"], figure').evaluateAll((list) => list.map((el) => (el.tagName === 'FIGURE' ? `图${(el as HTMLElement).dataset.size}` : (el as HTMLElement).dataset.id)))
    await expect.poll(order).toEqual(['c004-0001', 'c004-0002', 'c004-0003', '图small', 'c004-0004', '图page'])
    if (!drawn) return
    /** 图的上边、下边和四个角是什么颜色 */
    const colors = (img: ReturnType<App['page']['getByRole']>) =>
      img.evaluate(async (el) => {
        const it = el as HTMLImageElement
        await it.decode()
        const canvas = document.createElement('canvas')
        const [w, h] = [it.naturalWidth, it.naturalHeight]
        ;[canvas.width, canvas.height] = [w, h]
        const c = canvas.getContext('2d') as CanvasRenderingContext2D
        c.drawImage(it, 0, 0)
        const at = (x: number, y: number) => {
          const [r = 0, , b = 0] = c.getImageData(x, y, 1, 1).data
          return r > 150 && b < 100 ? '红' : b > 150 && r < 100 ? '蓝' : `${r},${b}`
        }
        return { size: [w, h], seen: [at(3, 3), at(w - 4, 3), at(w >> 1, h >> 2), at(w >> 1, (h * 3) >> 2), at(3, h - 4), at(w - 4, h - 4)].join('') }
      })
    const pictures = reader.picture.open
    await expect(pictures).toHaveCount(2)
    // 照原图的大小裁，没有带上旁边的字和白边
    expect(await colors(pictures.nth(0).getByRole('img'))).toEqual({ size: [300, 400], seen: '红红红蓝蓝蓝' })
    expect(await colors(pictures.nth(1).getByRole('img'))).toEqual({ size: [420, 595], seen: '红红红蓝蓝蓝' })
    await pictures.nth(0).scrollIntoViewIfNeeded()
    await pictures.nth(0).click()
    await expect(reader.picture.dialog).toBeVisible()
    const preview = reader.picture.dialog.getByRole('img')
    const width = await preview.evaluate((el) => el.getBoundingClientRect().width)
    await reader.picture.zoom.click()
    await expect.poll(() => preview.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(width * 1.9)
    await reader.picture.close.click()
    await reader.goTo('c005')
    await expect.poll(() => colors(reader.picture.open.getByRole('img')).then((c) => c.seen)).toBe('红红红蓝蓝蓝')
    // 关掉再打开，图还在
    await app.reopen()
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await expect(reader.picture.open).toHaveCount(1)
  })

  test('画插图时缺解码器：停下来等，重试以后只补没画好的', async ({ app, page }) => {
    await page.context().route(DECODERS, (route) => route.abort())
    await choose(app, illustrated())
    const f = app.importing
    await expect(f.chapters).toContainText('第四章　雪')
    test.skip(!(await canDraw(app)), '这个浏览器画不了插图')
    // 预览照样有这张图，不说它坏了
    await expect(f.status).toContainText('4 张插图')
    await f.submit.click()
    const { reader } = app
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await reader.goTo('c005')
    await expect.poll(() => reader.plain('c005-0001')).toBe('第四章　雪')
    await expect(reader.text.locator('figure')).toHaveCount(1)
    await expect(reader.picture.open).toHaveCount(0)
    await page.context().unroute(DECODERS)
    // 没做完的导入，重新打开应用后自己接着做
    await app.reopen()
    await expect(reader.picture.open).toHaveCount(1, { timeout: 20_000 })
  })

  test('选项平时收起；换方向、留页眉、不合并换行，马上看到结果，填好的书名不变', async ({ app, page }) => {
    await choose(app, novel())
    const f = app.importing
    await expect(f.opening).toContainText('平塚先生が雪を見た。')
    await expect(f.pdfMargins).toBeHidden()
    await f.title.fill('改过的书名')
    const stats = await f.status.textContent()
    await f.pdfOptions.click()
    await expect(f.pdfDirection('auto')).toHaveAttribute('aria-pressed', 'true')
    await expect(f.pdfMargins).toBeChecked()
    await expect(f.pdfReflow).toBeChecked()
    expect(await withoutTestId(page)).toEqual([])

    // 留下页眉和页码，字数变多
    await f.pdfMargins.click()
    await expect(f.status).toHaveAttribute('data-state', 'ready')
    await expect(f.status).not.toHaveText(stats ?? '')
    await f.pdfMargins.click()
    await expect(f.status).toHaveText(stats ?? '')
    // 竖排的书硬当成横排，读出来的顺序就不对了
    await f.pdfDirection('horizontal').click()
    await expect(f.opening).not.toContainText('平塚先生が雪を見た。')
    await f.pdfDirection('vertical').click()
    await expect(f.opening).toContainText('平塚先生が雪を見た。')
    await expect(f.title).toHaveValue('改过的书名')
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    expect(path(app)).toMatch(/-v$/)
    expect(await app.reader.plain('c002-0002')).toBe('平塚先生が雪を見た。')

    // 换过选项的也认得是同一本
    await app.reader.back.click()
    await app.openImport.click()
    await f.file.setInputFiles(pdfFile(novel()))
    await expect(f.chapters).toBeVisible()
    await f.submit.click()
    await f.openExisting.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    expect(path(app)).toMatch(/-v$/)
  })

  test('有的页没有字、有的页是乱码、有的页打不开，都说清楚是第几页，照样能导入', async ({ app }) => {
    await choose(app, troubled())
    const f = app.importing
    await expect(f.pdfNotice).toBeVisible()
    for (const code of ['blank', 'pictured', 'garbled', 'failed'] as const) await expect(f.pdfNotice).toContainText(text('import', `pdf.${code}`).split(/\{\{.*?\}\}/)[1] ?? '')
    await expect(f.pdfNotice).toContainText('–')
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  })

  test('一页只有一句的也能导入，提醒文字很少', async ({ app }) => {
    await choose(app, makePdf({ title: 'Count', pages: ['One.', 'Two.', 'Three.'].map((line) => ({ texts: [{ text: line, x: 60, y: 70, font: 'latin' as const }] })) }))
    const f = app.importing
    await expect(f.pdfNotice).toContainText(text('import', 'pdf.sparse'))
    await f.language('en').click()
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await expect.poll(() => app.reader.plain('c001-0002')).toBe('Two.')
  })

  test('扫描件、有密码、不许复制、坏了的，各说各的原因，书架上不多出东西', async ({ app }) => {
    await app.start()
    await app.openImport.click()
    const f = app.importing
    const page = { texts: [{ text: 'It is raining.', x: 60, y: 70, font: 'latin' as const }] }
    for (const [bytes, code] of [
      [scan(), 'scan'],
      [makePdf({ pages: [page], password: 'secret' }), 'locked'],
      [makePdf({ pages: [page], noCopy: true }), 'drm'],
      [new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<'), 'broken'],
    ] as const) {
      await f.file.setInputFiles(pdfFile(bytes, `${code}.pdf`))
      await expect(f.dialog).toContainText(`${code}.pdf`)
      await expect(f.status).toHaveText(text('import', `problem.${code}`))
      await expect(f.submit).toBeDisabled()
    }
    await f.cancel.click()
    await expect(app.shelf.openBook).toHaveAttribute('data-id', 'yume')
  })

  test('读到一半取消，再打开可以重试；编码表取不到时说没有连上，不说文件坏了', async ({ app, page }) => {
    const hold = Promise.withResolvers<void>()
    await page.context().route(MAPS, async (route) => {
      await hold.promise
      await route.abort().catch(() => undefined)
    })
    await choose(app, novel())
    const f = app.importing
    await expect(f.progress).toHaveAttribute('aria-valuemax', /\d/)
    await expect(f.progress).toHaveAttribute('aria-valuenow', /^[01]$/)
    await f.cancel.click()
    await expect(f.dialog).toBeHidden()
    hold.resolve()
    await app.openImport.click()
    await expect(f.progress).toBeHidden()
    await f.retryFile.click()
    await expect(f.status).toHaveText(text('import', 'problem.worker'))
    await expect(f.dialog).toContainText('rain.pdf')
    await page.context().unroute(MAPS)
    await f.retryFile.click()
    await expect(f.opening).toContainText('平塚先生が雪を見た。')
  })

  test('英语的编码不用编码表，不去取', async ({ app, page }) => {
    let asked = 0
    page.context().on('request', (r) => {
      if (/cmaps-/.test(r.url())) asked++
    })
    await choose(app, english())
    await expect(app.importing.opening).toContainText('extraordinary hat')
    await expect(app.importing.language('en')).toHaveAttribute('aria-pressed', 'true')
    expect(asked).toBe(0)
  })
})

test.describe('离线', () => {
  test('用过一次以后，断网也能导入带插图的 PDF；从来没用过时保留文件，联网后重试', async ({ app, browserName, page }) => {
    test.skip(browserName !== 'chromium', 'Service Worker 离线测试在 Chromium 中验证')
    await app.start('/')
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true)
    const f = app.importing
    await app.goOffline()
    await app.openImport.click()
    await f.file.setInputFiles(pdfFile(illustrated()))
    await expect(f.status).toHaveText(text('import', 'problem.offlineResource'))
    await expect(f.dialog).toContainText('rain.pdf')
    app.offline = false
    await page.context().setOffline(false)
    await f.retryFile.click()
    await expect(f.chapters).toBeVisible()
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })

    await app.goOffline()
    await app.start('/')
    await app.openImport.click()
    await f.file.setInputFiles(pdfFile(illustrated('別の本')))
    await expect(f.title).toHaveValue('別の本')
    await f.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    expect(await app.reader.plain('c002-0002')).toBe('平塚先生が雪を見た。')
    // 解码器也留在本机，少见格式的图照样画得出来
    await app.reader.goTo('c005')
    await expect(app.reader.picture.open).toHaveCount(1, { timeout: 15_000 })
  })
})
