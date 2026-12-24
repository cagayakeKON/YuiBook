import { GOOD } from '../../fakes/services.ts'
import { expect, test, text } from '../test.ts'

const money = (cost: number) => text('settings', 'usage.dollars', { cost: cost.toFixed(cost < 0.095 ? 3 : 2) })

test('念了几句以后，次数、token、金额和对方收到的对得上；再听一遍算省下的', async ({ app, services }) => {
  test.slow()
  await app.start()
  await app.settings.go('usage')
  await expect(app.usage.empty).toBeVisible()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openBook('rasho')
  await app.reader.turnTo('c001-0001')
  await app.reader.word('c001-0001', 0).click()
  await app.speech.ai.click()
  await expect.poll(async () => (await app.heard()).length).toBe(1)
  // 关掉再打开，再听一遍。单句循环时同一句不重复算
  await app.reopen()
  await app.reader.turnTo('c001-0001')
  await app.reader.word('c001-0001', 0).click()
  await expect.poll(async () => (await app.heard()).length).toBe(1)
  expect(services.count.said).toBe(1)
  // 等这一笔记好了再离开
  await app.reopen()
  await app.start()
  await app.settings.go('usage')
  // 问到了实际的数字，就不写“约”
  const letters = services.said[0]?.input.length ?? 0
  const model = app.usage.model('google/gemini-3.8-flash-lite-tts')
  await expect(model).toContainText(text('settings', 'usage.asked', { count: '1', input: String(letters + 10), output: String(letters * 4) }), { timeout: 15_000 })
  await expect(app.usage.total).toHaveText(money(Math.max(0.001, letters * 1e-5)))
  await expect(app.usage.book('rasho')).toContainText('羅生門')
  await expect(app.usage.stored).toContainText(text('settings', 'usage.stored.reused', { count: '1' }))
  await app.usage.by('tokens').click()
  await expect(app.usage.total).toHaveText(String(letters * 5 + 10))
})

test('换时间、只看一种、点一天，数字跟着变；图和表格里的一样', async ({ app, page }) => {
  await app.start()
  await app.usage.pretend()
  await app.settings.go('usage')
  await expect(app.usage.chart).toBeVisible()
  const total = async () => Number((await app.usage.total.textContent())?.replace(/[^\d.]/g, ''))
  const all = await total()
  await app.usage.use('speech').click()
  const speech = await total()
  expect(speech).toBeLessThan(all)
  await expect(app.usage.models).toHaveCount(1)
  await app.usage.use('speech').click()
  expect(await total()).toBe(all)
  await app.usage.span('year').click()
  expect(await total()).toBeGreaterThan(all)
  await app.usage.span('week').click()

  // 最右边是今天，第 3 根是对齐的那天
  const box = await app.usage.chart.boundingBox()
  if (!box) throw new Error('没有图')
  await page.mouse.click(box.x + box.width * 0.42, box.y + 120)
  await expect(app.usage.all).toBeVisible()
  const day = await total()
  await app.usage.toggle.click()
  await expect(app.usage.chosen).toHaveCount(1)
  expect(Number((await app.usage.chosen.locator('td').nth(1).textContent())?.replace(/[^\d.]/g, ''))).toBe(day)
  await app.usage.all.click()
  await expect(app.usage.chosen).toHaveCount(0)

  // 语音识别没有 token，写的是时长，不进合计
  await app.usage.by('tokens').click()
  await expect(app.usage.use('hear')).toBeDisabled()
  await expect(app.usage.use('hear')).toContainText('2:15:30')
})

test('整理存下来的解释和朗读：先问一次，再从这台设备上拿掉一本书的', async ({ app }) => {
  await app.start()
  await app.usage.pretend()
  await app.settings.go('usage')
  await app.usage.tidy.click()
  await expect(app.usage.rows).toHaveCount(5)
  await app.usage.discard('speech', 'yume').click()
  await app.usage.submit.click()
  await expect(app.usage.rows).toHaveCount(4)
  // 解释是另外一份，还在
  await app.usage.discard('explain', 'yume').click()
  await app.usage.submit.click()
  await expect(app.usage.rows).toHaveCount(3)
  await app.usage.discard('explain').click()
  await app.usage.submit.click()
  await expect(app.usage.rows).toHaveCount(2)
  await app.settings.back.click()
  await expect(app.usage.stored).toContainText(text('settings', 'usage.stored.size', { size: '29' }))
})
