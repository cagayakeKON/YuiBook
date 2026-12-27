import { GOOD } from '../../fakes/services.ts'
import { file, pictureBook, resumeBook } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'

/**
 * 一章很长、又没有存着的排版时，从中间打开：先画停着的那一句，前后和整章在后面补。
 * 补的时候眼前的字不能动，翻页一个字不多、一个字不少，也不能把猜的页码给人看、存下来。
 */
test.beforeEach(async ({ page }) => {
  test.slow()
  // 应用说自己走了哪条路。平时没有人听，只在测试和测速时有
  await page.addInitScript(() => {
    const told: string[] = []
    const counted: Record<string, number> = {}
    Object.assign(window, {
      told,
      counted,
      __yuibookTrace: (name: string, value: unknown) => {
        counted[name] = (counted[name] ?? 0) + 1
        if (name === 'path') told.push(String(value))
      },
    })
  })
})
/** 这一次打开应用以后，量了几份（measured）、接着用了几份（reused） */
const count = (app: App, name: 'measured' | 'reused') => app.page.evaluate((x) => (window as unknown as { counted: Record<string, number> }).counted[x] ?? 0, name)
const paths = (app: App) => app.page.evaluate(() => (window as unknown as { told: string[] }).told)

/** 导入以后停在第二章的某一句，再去掉存着的排版，回到书架 */
async function leaveAt(app: App, find: string): Promise<{ book: string; at: string }> {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(resumeBook(), 'resume.epub'))
  await expect(app.importing.chapters).toBeVisible({ timeout: 15_000 })
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 25_000 })
  if ((await app.reader.root.getAttribute('data-layout')) === 'scroll') await app.reader.turnBy('pages')
  await app.reader.openFind()
  await app.reader.find.input.fill(find)
  const hit = app.reader.find.items.first()
  await expect(hit).toBeVisible({ timeout: 15_000 })
  const at = (await hit.getAttribute('data-id')) ?? ''
  await hit.click()
  await see(app, at)
  if (await app.reader.analysis.isVisible()) await app.reader.close.click()
  const book = (await app.reader.root.getAttribute('data-id')) ?? ''
  // 位置停一会儿才存。离开时存着的排版会写一次，所以回到书架以后再去掉
  await app.page.waitForTimeout(500)
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await forget(app)
  return { book, at }
}
/** 这一句在眼前这一页上。一句占几页时，工具自己算的“在不在画面里”不准，所以看它的词 */
const see = (app: App, at: string) => expect.poll(async () => (await app.reader.onPage()).some((w) => w.startsWith(`${at}/`)), { timeout: 8000 }).toBe(true)
/** 去掉存着的排版，重新打开应用：和很久没有读、换了字号以后第一次打开一样 */
async function forget(app: App) {
  await app.page.evaluate(() => localStorage.removeItem('yuibook.lastPages'))
  await app.start()
  await app.page.evaluate(() => localStorage.removeItem('yuibook.lastPages'))
}
/** 几页连起来，要和书里的顺序一样，一个不多、一个不少 */
function inOrder(pages: string[][], all: string[]) {
  const seen = pages.flatMap((p) => p.filter((w) => !w.startsWith('#')))
  const from = all.indexOf(seen[0] ?? '')
  expect(from).toBeGreaterThanOrEqual(0)
  expect(seen).toEqual(all.slice(from, from + seen.length))
}
const kept = (app: App) => app.page.evaluate(() => JSON.parse(localStorage.getItem('yuibook.lastPages') ?? '[]') as [string, { first: number; last: number; page: number; pages: number; starts: { column: number }[] }][])

test('没有存着的排版：先画停着的那一句，后面补齐以后眼前一个字也没动，不给人看猜的页码', async ({ app, page }) => {
  const { book, at } = await leaveAt(app, '記録290')
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  const first = await app.reader.onPage()
  const state = await app.reader.root.getAttribute('data-state')
  expect(first.length).toBeGreaterThan(20)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  expect(await app.reader.onPage()).toEqual(first)
  expect(state).toBe('opening')
  expect(await paths(app)).toContain('local')
  // 存下来的只有每一份的位置，没有眼前是第几页
  await expect.poll(async () => (await kept(app)).length).toBe(1)
  const [, page1] = (await kept(app))[0] ?? []
  const folio = (await app.reader.folio.count()) ? await app.reader.folio.textContent() : null
  if (folio === null) expect(page1).toMatchObject({ first: 0, last: -1 })
  expect(page1?.starts[0]?.column).toBe(0)
  expect(await page.locator('article > [data-run]').count()).toBeLessThanOrEqual(14)
  // 再打开一次用的是整章的排版，还是那一句
  await app.reader.back.click()
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(app.reader.folio).toContainText(' / ')
  expect((await paths(app)).at(-1)).toBe('exact-session')
})

test('整章还没有排完就合上，再打开：量过的接着用，每一份的位置和从头量的一模一样', async ({ app }) => {
  const { book, at } = await leaveAt(app, '記録290')
  const settled = async () => {
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
    await expect.poll(async () => (await kept(app)).length).toBe(1)
    const [, page] = (await kept(app))[0] ?? []
    return { pages: page?.pages, starts: page?.starts }
  }
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  // 眼前几份量完，整章也从头量了几份
  await expect.poll(() => count(app, 'measured'), { intervals: [20] }).toBeGreaterThan(9)
  expect(await app.reader.root.getAttribute('data-state')).toBe('opening')
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  const again = await settled()
  expect(await count(app, 'reused')).toBeGreaterThan(0)

  // 重新打开应用，什么都没有量过
  await app.reader.back.click()
  await forget(app)
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  expect(again).toEqual(await settled())
})

test('刚打开就往回翻、来回翻，前后都接得上', async ({ app }) => {
  const { book, at } = await leaveAt(app, '記録290')
  const all = await (async () => {
    await app.shelf.cover(book).click()
    await expect(app.reader.sentence(at)).toBeInViewport()
    return app.reader.inChapter('c002')
  })()
  const start = await app.reader.onPage()
  const back1 = await app.reader.flip('ArrowLeft', start)
  const back2 = await app.reader.flip('ArrowLeft', back1)
  inOrder([back2, back1, start], all)
  expect(await app.reader.flip('ArrowRight', back2)).toEqual(back1)
  expect(await app.reader.flip('ArrowRight', back1)).toEqual(start)
  const next1 = await app.reader.flip('ArrowRight', start)
  const next2 = await app.reader.flip('ArrowRight', next1)
  inOrder([start, next1, next2], all)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  expect(await app.reader.onPage()).toEqual(next2)
})

for (const [way, key, edge] of [
  ['往回翻到上一章', 'ArrowLeft', 'c001'],
  ['往后翻到下一章', 'ArrowRight', 'c003'],
] as const)
  test(`从中间打开，一直${way}：整章连得上，头尾才换章`, async ({ app }) => {
    test.setTimeout(150_000)
    const { book, at } = await leaveAt(app, '記録290')
    await app.shelf.cover(book).click()
    await expect(app.reader.sentence(at)).toBeInViewport()
    const all = await app.reader.inChapter('c002')
    const pages = [await app.reader.onPage()]
    for (let i = 0; i < 200; i++) {
      const now = await app.reader.flip(key, pages.at(-1))
      if ((await app.reader.text.getAttribute('data-id')) === edge) break
      pages.push(now)
    }
    await expect(app.reader.text).toHaveAttribute('data-id', edge)
    if (key === 'ArrowLeft') pages.reverse()
    inOrder(pages, all)
    const words = pages.flat().filter((w) => !w.startsWith('#'))
    expect(key === 'ArrowLeft' ? words[0] : words.at(-1)).toBe(key === 'ArrowLeft' ? all[0] : all.at(-1))
  })

/** 重新打开，停在整章排好以前的样子：眼前几页都是从中间排起的 */
async function openLocal(app: App, book: string, at: string) {
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  expect(await paths(app)).toContain('local')
}

test('窗口变窄再变回来、马上又翻页：一直跟着正在读的那一句，回到原来的大小时还是原来的一页', async ({ app, page }) => {
  const { book, at } = await leaveAt(app, '記録290')
  await openLocal(app, book, at)
  const first = await app.reader.onPage()
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 }
  for (const by of [60, 30, 0]) {
    await page.setViewportSize({ width: width - by, height: height - by })
    await expect(app.reader.sentence(at)).toBeInViewport()
  }
  await expect.poll(async () => (await app.reader.onPage()).join()).toBe(first.join())
  const all = await app.reader.inChapter('c002')
  inOrder([first, await app.reader.flip('ArrowRight', first)], all)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
})

test('还在后面补的时候选了字、夹了书签：补齐、翻走再翻回来都还在，书签跳得回来', async ({ app, page }) => {
  const { book, at } = await leaveAt(app, '記録290')
  await openLocal(app, book, at)
  await app.reader.select(at, 0, 2)
  const picked = await page.evaluate(() => getSelection()?.toString() ?? '')
  expect(picked.length).toBeGreaterThan(1)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe(picked)
  await page.evaluate(() => getSelection()?.removeAllRanges())
  await app.reader.bookmarks.toggle.click()
  await expect(app.reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  for (let i = 0; i < 6; i++) await app.reader.flip('ArrowRight')
  await expect(app.reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'false')
  await app.reader.openBookmarks()
  await app.reader.bookmarks.items.first().click()
  await expect(app.reader.sentence(at)).toBeInViewport()
})

test('一打开就连续朗读：念到哪一句，那一句就在眼前，整章排好的时候也不跳', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const { book, at } = await leaveAt(app, '記録290')
  // 念得长一些，由“下一句”往前推：自动往下念走的是同一条路，只是慢得多
  services.pace = 0.6
  await openLocal(app, book, at)
  await app.reader.toggleSound()
  await app.speech.ai.click()
  await expect(app.reader.spoken.first()).toBeVisible()
  const order = [...new Set((await app.reader.inChapter('c002')).map((w) => w.split('/')[0] ?? ''))]
  let id = (await app.reader.spoken.first().getAttribute('data-id')) ?? ''
  for (let i = 0; i < 30; i++) {
    await see(app, id)
    const next = order[order.indexOf(id) + 1] ?? ''
    await app.reader.sound.next.click()
    await expect(app.reader.spoken.first()).toHaveAttribute('data-id', next)
    id = next
  }
  await see(app, id)
  await app.reader.toggleSound()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await see(app, id)
})

test('字体来得很慢：先用别的字体给人看，字体到了还停在那一句，前后也接得上', async ({ app, page }) => {
  const { book, at } = await leaveAt(app, '記録290')
  let slow = true
  await page.route(/\.woff2$/, async (route) => {
    if (slow) await new Promise((done) => setTimeout(done, 2500))
    await route.continue()
  })
  await openLocal(app, book, at)
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
  await expect(app.reader.sentence(at)).toBeInViewport()
  slow = false
  const all = await app.reader.inChapter('c002')
  const now = await app.reader.onPage()
  const back = await app.reader.flip('ArrowLeft', now)
  expect(await app.reader.flip('ArrowRight', back)).toEqual(now)
  inOrder([back, now, await app.reader.flip('ArrowRight', now)], all)
})

test('停在一句很长的话中间、停在一张整页的图上：重新打开还是那个字、那张图', async ({ app, page }) => {
  const { book } = await leaveAt(app, '長文')
  await app.shelf.cover(book).click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  const long = (await app.reader.onPage()).at(-1)?.split('/')[0] ?? ''
  // 翻到这一句中间：整页都是它
  const only = async () => (await app.reader.onPage()).every((w) => w.startsWith(`${long}/`))
  for (let i = 0; i < 4 && !(await only()); i++) await app.reader.flip('ArrowRight')
  expect(await only()).toBe(true)
  const middle = await app.reader.onPage()
  await page.waitForTimeout(500)
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  // 只去掉排版，留着停在第几个字
  const spotless = () => page.evaluate(() => localStorage.setItem('yuibook.lastPages', JSON.stringify((JSON.parse(localStorage.getItem('yuibook.lastPages') ?? '[]') as [string, { look: string }][]).map(([id, v]) => [id, { ...v, look: 'old' }]))))
  await spotless()
  await app.start()
  await app.shelf.cover(book).click()
  await expect.poll(async () => (await app.reader.onPage()).length).toBeGreaterThan(20)
  const again = await app.reader.onPage()
  expect(again).toContain(middle[0])
  // 翻到整页的图
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  const picture = async () => (await app.reader.onPage()).some((w) => w.startsWith('#'))
  for (let i = 0; i < 60 && !(await picture()); i++) await app.reader.flip('ArrowRight')
  const seen = (await app.reader.onPage()).find((w) => w.startsWith('#'))
  expect(seen).toBeTruthy()
  await page.waitForTimeout(500)
  await app.reader.back.click()
  await expect(app.shelf.root).toBeVisible()
  await spotless()
  await app.start()
  await app.shelf.cover(book).click()
  await expect.poll(() => app.reader.onPage()).toContain(seen)
})

test('开了就关二十次：每次都回到那一句，书架停在原处，画着的东西不越积越多', async ({ app, page }) => {
  test.setTimeout(150_000)
  const { book, at } = await leaveAt(app, '記録290')
  const nodes: number[] = []
  const cover = app.shelf.cover(book)
  await cover.scrollIntoViewIfNeeded()
  const top = () => app.shelf.root.evaluate((e) => Math.round((e.closest('main') ?? e).scrollTop))
  const from = await top()
  for (let i = 0; i < 20; i++) {
    await cover.click()
    await expect(app.reader.sentence(at)).toBeInViewport()
    // 有时马上走，有时等一会儿，也有用浏览器的后退的
    if (i % 3 === 1) await page.waitForTimeout(350)
    if (i % 4 === 3) await page.goBack()
    else await app.reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    expect(Math.abs((await top()) - from)).toBeLessThanOrEqual(1)
    nodes.push(await page.evaluate(() => document.getElementsByTagName('*').length))
  }
  expect(Math.max(...nodes.slice(-5))).toBeLessThanOrEqual(Math.max(...nodes.slice(0, 5)) * 1.05)
  await app.shelf.cover(book).click()
  await expect(app.reader.sentence(at)).toBeInViewport()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
})

/** 只有图的一章、章首的图，里面没有句子，进度记不下：要另外记着，不能退回到读过的那一句（2026-12-26） */
for (const way of ['pages', 'scroll'] as const)
  test(`${way === 'pages' ? '翻页' : '滚动'}时停在只有图的地方离开，再打开还是那张图；读了字就回到字`, async ({ app, page }) => {
    await app.start()
    await app.openImport.click()
    await app.importing.file.setInputFiles(file(pictureBook(), 'pictures.epub'))
    await expect(app.importing.chapters).toBeVisible({ timeout: 15_000 })
    await app.importing.submit.click()
    const { reader } = app
    const ready = () => expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
    await ready()
    if ((await reader.root.getAttribute('data-layout')) === 'scroll' ? way === 'pages' : way === 'scroll') await reader.turnBy(way)
    const book = (await reader.root.getAttribute('data-id')) ?? ''
    const chapter = (id: string) => expect(reader.text).toHaveAttribute('data-id', id)
    /** 合上再从书架打开。cold 是连应用也重新打开 */
    const again = async ({ cold = false } = {}) => {
      await reader.showHeader()
      await reader.back.click()
      await expect(app.shelf.root).toBeVisible()
      if (cold) await app.start()
      await app.shelf.cover(book).click()
      await ready()
    }

    // 第一页是彩页：翻到第二页，再翻回来。正文从第二章开始，扉页在它前面
    await chapter('c002')
    await page.keyboard.press('ArrowLeft')
    await chapter('c001')
    await reader.goTo('c002')
    await chapter('c002')
    await page.keyboard.press('ArrowLeft')
    await chapter('c001')
    await expect(reader.picture.open).toBeInViewport()
    await again()
    await chapter('c001')
    await expect(reader.picture.open).toBeInViewport()
    await again({ cold: true })
    await chapter('c001')
    await expect(reader.picture.open).toBeInViewport()

    // 读过后面的字，再翻回夹在中间的图
    await reader.goTo('c004')
    await expect(reader.sentence('c004-0001')).toBeInViewport()
    await page.waitForTimeout(500)
    await page.keyboard.press('ArrowLeft')
    await chapter('c003')
    await again()
    await chapter('c003')
    await expect(reader.picture.open).toBeInViewport()

    // 又去读了字，图就不算数了
    await reader.goTo('c004')
    await expect(reader.sentence('c004-0001')).toBeInViewport()
    await again()
    await chapter('c004')
    await expect(reader.sentence('c004-0001')).toBeInViewport()
  })

test('章首连着两张图，还没有读到字：停在哪张离开，再打开就是哪张', async ({ app, page }) => {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(pictureBook(), 'pictures.epub'))
  await expect(app.importing.chapters).toBeVisible({ timeout: 15_000 })
  await app.importing.submit.click()
  const { reader } = app
  const ready = () => expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await ready()
  if ((await reader.root.getAttribute('data-layout')) === 'scroll') await reader.turnBy('pages')
  test.skip((await reader.root.getAttribute('data-layout')) === 'two', '一次看两页时，这两张图旁边都有扉页或者字')
  const book = (await reader.root.getAttribute('data-id')) ?? ''
  const here = async () => [await reader.text.getAttribute('data-id'), ...(await reader.onPage())]
  let old = ['']
  for (let i = 0; i < 2; i++) {
    await reader.flip('ArrowRight')
    const now = await here()
    expect(now).toEqual(['c002', expect.stringMatching(/^#/)])
    expect(now).not.toEqual(old)
    old = now as string[]
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    await app.shelf.cover(book).click()
    await ready()
    await expect.poll(here).toEqual(now)
  }
  // 从头读：回到扉页，不是那张图
  await reader.flip('ArrowRight')
  await page.waitForTimeout(500)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(here).toEqual(old)
  await reader.back.click()
  await app.shelf.menu(book, 'Restart')
  await app.shelf.cover(book).click()
  await ready()
  await expect(reader.plate).toBeInViewport()
})

test('往下滚的长章，停在中间连着的整页图上离开：再打开还是那张图，前后补齐时它不动', async ({ app, page }) => {
  await app.start()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(resumeBook(), 'resume.epub'))
  await expect(app.importing.chapters).toBeVisible({ timeout: 15_000 })
  await app.importing.submit.click()
  const { reader } = app
  await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 25_000 })
  if ((await reader.root.getAttribute('data-layout')) !== 'scroll') await reader.turnBy('scroll')
  const book = (await reader.root.getAttribute('data-id')) ?? ''
  const art = await reader.scrollToPair('記録660）')
  expect(art).not.toBe('')
  // 位置停一会儿才存
  await page.waitForTimeout(500)
  for (const cold of [false, true]) {
    await reader.back.click()
    await expect(app.shelf.root).toBeVisible()
    if (cold) await app.start()
    await app.shelf.cover(book).click()
    await expect(reader.root).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
    // 刚打开就是那张图；前后的正文补齐、估的高度换成量的以后，它也没有动
    await expect.poll(async () => (await reader.artInView()).block).toBe(art)
    const { top } = await reader.artInView()
    await reader.rest()
    const now = await reader.artInView()
    expect(now.block).toBe(art)
    expect(Math.abs(now.top - top)).toBeLessThanOrEqual(2)
    await page.waitForTimeout(500)
  }
})
