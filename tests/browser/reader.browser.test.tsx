import { expect, type Page, test } from '@playwright/test'

type Cases = typeof import('../../apps/web/src/testing/browser.tsx')
const run = <K extends keyof Cases>(page: Page, name: K): Promise<Awaited<ReturnType<Cases[K]>>> =>
  page.evaluate(
    async ({ url, name }) => {
      const cases: Cases = await import(url)
      return cases[name]()
    },
    { url: '/src/testing/browser.tsx', name },
  ) as Promise<Awaited<ReturnType<Cases[K]>>>

test.beforeEach(async ({ page }) => {
  await page.goto('/src/testing/browser.html')
})

test('翻页排版缓存在真实浏览器中合并写入并在 flush / pagehide 时落盘', async ({ page }) => {
  const res = await run(page, 'lastPageCoalesceInBrowser')
  expect(res).toEqual({
    beforeFlush: { calls: 0, memPage: 3 },
    afterFlush: { calls: 1, memPage: 3 },
    afterPagehide: { calls: 2, memPage: 4 },
  })
})

test('useWidth 通过 ResizeObserver 测量并按 key 缓存上次宽度，重挂载首帧免回流复用', async ({ page }) => {
  const res = await run(page, 'widthCacheAndResize')
  expect(res.firstMeasured).toBe(320)
  expect(res.resized).toBe(480)
  expect(res.remountInitial).toBe(480)
})

test('阅读器会话确认在真实浏览器环境下严格隔离跨书与过期会话', async ({ page }) => {
  const res = await run(page, 'readerSessionIsolation')
  expect(res).toEqual({
    confirmedA: true,
    afterStaleConfirm: { bookId: 'book-b', confirmed: false },
  })
})

test('AI 重新切过词的一句，每一行仍断在原来的地方', async ({ page }) => {
  expect(await run(page, 'recutLines')).toEqual({ different: [], wrapped: true, split: true })
})
