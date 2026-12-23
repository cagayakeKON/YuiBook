import { GOOD } from '../../fakes/services.ts'
import { expect, test } from '../test.ts'

const spoken = (heard: string[]) => heard.filter((h) => h.startsWith('朗读')).length

test('没选过：点一句只读这一句', async ({ app }) => {
  const reader = await app.openBook('rasho')
  await reader.turnTo('c001-0001')
  await reader.word('c001-0001', 0).click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0001')
  await expect.poll(async () => spoken(await app.heard())).toBe(1)
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')
  expect(spoken(await app.heard())).toBe(1)
})

test('选了连续朗读：点一句就看解释，并从那里一直往下读；关掉再打开还是这样', async ({ app }) => {
  const reader = await app.openBook('rasho')
  await reader.tapTo('onward')
  await app.reopen()
  await reader.turnTo('c001-0001')
  await reader.word('c001-0001', 0).click()
  await expect(reader.analysis).toBeVisible()
  await expect.poll(async () => spoken(await app.heard())).toBeGreaterThan(1)
  await reader.sound.toggle.click()
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')
})

test('连续朗读时，点正在读的那句就停下来看，不用等它读完', async ({ app }) => {
  // 有录音的，一句要读好几秒
  const reader = await app.openBook('yume')
  await reader.tapTo('onward')
  await reader.turnTo('c001-0002')
  await reader.word('c001-0002', 0).click()
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
  await reader.openWord('c001-0002', 1).click()
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
})

test('选了不朗读：点一句只看解释，不出声也不花钱；点朗读按钮才读', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await app.openBook('rasho')
  await reader.tapTo('quiet')
  await reader.turnTo('c001-0001')
  await reader.word('c001-0001', 0).click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0001')
  const second = await reader.plain('c001-0002')
  await reader.word('c001-0002', 0).click()
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0002')
  await expect(app.speech.ask).toBeHidden()
  expect(await app.heard()).toEqual([])
  expect(services.count.said).toBe(0)

  await reader.listenOnce.click()
  await app.speech.ai.click()
  await expect.poll(async () => (await app.heard()).length).toBe(1)
  expect(services.said[0]?.input).toBe(second)
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')
})

test('选了不朗读，正在连续听的时候点另一句，就停下来看那一句', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.tapTo('quiet')
  await reader.turnTo('c001-0002')
  await reader.sound.toggle.click()
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
  await reader.word('c001-0003', 0).click()
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'paused')
  await expect(reader.analysis).toHaveAttribute('data-id', 'c001-0003')
  await reader.menu('ListenOn')
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
})
