import { GOOD } from '../../fakes/services.ts'
import { checkPlayerCenter } from '../playerCenter.ts'
import { expect, test, text } from '../test.ts'

test('桌面朗读范围统一在点按设置，改范围不会开启自动朗读', async ({ app }) => {
  const reader = await app.openBook('yume')
  await reader.openTapSettings()
  await expect(reader.settings.panel).toContainText(text('reader', 'tap.range'))
  await expect(reader.settings.tap('once')).toHaveAttribute('aria-pressed', 'true')
  await reader.settings.tap('onward').click()
  await expect(reader.settings.tap('onward')).toHaveAttribute('aria-pressed', 'true')
  expect(await app.heard()).toEqual([])
  await reader.settings.close.click()
  await app.reopen()

  await reader.openTapSettings()
  await expect(reader.settings.tap('onward')).toHaveAttribute('aria-pressed', 'true')
  await reader.settings.action('explain').click()
  await expect(reader.settings.panel).toContainText(text('reader', 'tap.rangeModes'))
  await reader.settings.tap('once').press('Enter')
  await reader.settings.close.click()
  await reader.openTapSettings()
  await expect(reader.settings.tap('once')).toHaveAttribute('aria-pressed', 'true')
  await reader.settings.close.click()

  await reader.turnTo('c001-0001')
  await reader.word('c001-0001', 0).click()
  await expect(reader.analysis).toBeVisible()
  expect(await app.heard()).toEqual([])
})

test('桌面切换朗读范围后，从正文操作栏朗读会在句末停止或继续下一句', async ({ app, services }) => {
  services.pace = 0.1
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await app.openBook('rasho')
  await reader.turnTo('c001-0001')
  await reader.openTapSettings()
  await reader.settings.tap('onward').click()
  await reader.settings.tap('once').click()
  await reader.settings.close.click()
  await reader.word('c001-0001', 0).click()
  await reader.listenAction.click()
  await app.speech.ai.click()
  await expect.poll(app.heard).toHaveLength(1)
  await expect(reader.root).toHaveAttribute('data-playback', 'paused')
  expect(services.count.said).toBe(1)

  await reader.openTapSettings()
  await reader.settings.tap('onward').click()
  await reader.settings.close.click()
  await reader.word('c001-0001', 0).click()
  await reader.listenAction.click()
  await expect.poll(async () => (await app.heard()).length).toBeGreaterThan(2)
  await reader.toggleSound()
})

checkPlayerCenter()
