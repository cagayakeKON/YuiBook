import { expect, test } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'

test('手机收藏一万词：首尾、跳转、逐词揭晓、详情返回、切换双列保持位置', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/src/testing/browser.html')
  await page.evaluate(async (url) => (await import(url)).mountFavorites(), '/src/testing/favoritesBrowser.tsx')
  const f = ids.favorites
  const by = (id: string) => page.getByTestId(id)
  const scroll = page.locator('[data-scroller]').first()
  const jump = (part: number) =>
    scroll.evaluate((el, p) => {
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
      el.scrollTop = el.scrollHeight * p
    }, part)
  const items = scroll.getByTestId(f.item)
  const word = (text: string) => items.and(page.locator(`[data-id="${text}"]`))
  const atCenter = () =>
    scroll.evaluate((el, id) => {
      const b = el.getBoundingClientRect()
      const mid = b.y + b.height / 2
      return (
        Array.from(el.querySelectorAll(`[data-testid="${id}"]`))
          .find((node) => {
            const r = node.getBoundingClientRect()
            return r.top <= mid && r.bottom >= mid
          })
          ?.getAttribute('data-id') ?? ''
      )
    }, f.item)
  await expect(word('見本1')).toBeInViewport()
  await expect(by(f.kind).filter({ hasText: '单词' })).toContainText('10000')
  const counts = [await items.count()]
  await jump(0.5)
  await expect.poll(atCenter).toMatch(/^見本5\d{3}$/)
  const held = await atCenter()
  counts.push(await items.count())
  await by(f.conceal).click()
  const reveal = word(held).locator('xpath=ancestor::li').getByTestId(f.reveal)
  await reveal.click()
  await expect(reveal).toHaveCount(0)
  await jump(1)
  await expect(word('見本10000')).toBeInViewport()
  counts.push(await items.count())
  await jump(0.5)
  await expect(word(held)).toBeInViewport()
  await expect(reveal).toHaveCount(0)
  await by(f.conceal).click()
  await scroll
    .getByTestId(f.details)
    .and(page.locator(`[data-id="${held}"]`))
    .click()
  await expect(by(f.detailBack)).toBeVisible()
  await by(f.detailBack).click()
  await expect(word(held)).toBeInViewport()
  await by(f.display).click()
  await by(f.columns).and(page.locator('[data-id="2"]')).click()
  await by(f.displayDone).click()
  await expect(by(f.displayPage)).toBeHidden()
  await expect(word(held)).toBeInViewport()
  counts.push(await items.count())
  await jump(1)
  await expect(word('見本10000')).toBeInViewport()
  counts.push(await items.count())
  await jump(0)
  await expect(word('見本1')).toBeInViewport()
  expect(Math.max(...counts)).toBeLessThan(100)
  // 已经测过很多真实行高后，修改笔记会更新数据，不能让列表退回估高的位置。
  for (let i = 0; i < 12; i++) {
    const old = await scroll.getByTestId(f.item).first().getAttribute('data-id')
    await scroll.evaluate((el) => {
      el.scrollTop += el.clientHeight * 2
    })
    await expect(scroll.getByTestId(f.item).first()).not.toHaveAttribute('data-id', old ?? '')
  }
  const editing = await atCenter()
  expect(editing).toBeTruthy()
  const editWord = word(editing)
  const before = await editWord.evaluate((el) => el.getBoundingClientRect().top)
  await scroll
    .getByTestId(f.details)
    .and(page.locator(`[data-id="${editing}"]`))
    .click()
  await by(f.noteEdit).click()
  await by(f.noteInput).fill('第十二屏笔记')
  await by(f.noteInput).press('Escape')
  await expect(by(f.noteText)).toHaveText('第十二屏笔记')
  await by(f.detailBack).click()
  await expect(editWord).toBeInViewport()
  expect(Math.abs((await editWord.evaluate((el) => el.getBoundingClientRect().top)) - before)).toBeLessThan(2)
  await by(f.searchOpen).click()
  await by(f.search).fill('第十二屏笔记')
  await expect(items).toHaveCount(1)
  await expect(editWord).toBeInViewport()
  await by(f.searchClose).click()
  await expect(word('見本1')).toBeInViewport()
  await by(f.filter).click()
  await by(f.filterTagAll).click()
  await by(f.searchTag).fill('分组100')
  const lastTag = by(f.filterOption).filter({ hasText: '分组100' })
  await expect(lastTag.locator('small')).toHaveText('100')
  await lastTag.click()
  await expect(by(f.searchTag)).toBeHidden()
  await by(f.filterDone).click()
  await expect(word('見本100')).toBeInViewport()
  await expect(by(f.kind).filter({ hasText: '单词' })).toContainText('100')
  await jump(1)
  await expect(word('見本10000')).toBeInViewport()
  expect(await items.count()).toBeLessThan(100)
  console.log('一万词各次挂载条数', counts)
  expect(errors).toEqual([])
})
