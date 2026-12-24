import { GOOD } from '../../fakes/services.ts'
import { expect, test, text } from '../test.ts'

const voiced = (heard: string[]) => heard.filter((h) => h.startsWith('AI')).length
const system = (heard: string[]) => heard.filter((h) => h.startsWith('朗读')).length

test('第一次问要不要花钱；念过的关掉再打开、没有网也能听，不再请求', async ({ app, page, services }) => {
  test.slow()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openBook('rasho')
  services.thinking = 600
  await app.reader.sound.toggle.click()
  await expect(app.speech.ask).toBeVisible()
  // 价格是从列表里算的：每百万 6 美元，一秒 25 个 token
  await expect(app.speech.ask).toContainText(text('player', 'ask.cost', { dollars: '0.54' }))
  expect(services.count.said).toBe(0)
  await app.speech.ai.click()
  await expect(app.reader.sound.toggle).toHaveAttribute('aria-busy', 'true')
  await expect.poll(async () => voiced(await app.heard())).toBeGreaterThan(0)
  await expect(app.reader.sound.toggle).not.toHaveAttribute('aria-busy', 'true')
  await expect(app.reader.sound.open).toContainText(text('sound', 'ai'))
  await expect.poll(async () => voiced(await app.heard()), { timeout: 20_000 }).toBeGreaterThan(1)
  await app.reader.sound.toggle.click()
  await page.waitForTimeout(1500)
  const said = services.count.said
  // 只往后做了几句，没有一口气做完
  expect(said).toBeLessThan(9)
  expect(new Set(services.said.map((s) => s.input)).size).toBe(said)
  expect(services.said[0]).toMatchObject({ voice: 'Sulafat', model: 'google/gemini-3.8-flash-lite-tts', input: 'ある日の暮方の事である。' })
  expect(system(await app.heard())).toBe(0)

  services.down = true
  await app.reopen()
  await app.reader.turnTo('c001-0001')
  await app.reader.word('c001-0001', 0).click()
  await expect.poll(async () => voiced(await app.heard())).toBeGreaterThan(0)
  await expect(app.speech.ask).toBeHidden()
  expect(services.count.said).toBe(said)
})

test('选系统朗读就不花钱，以后也不再问；在设置里能换回来', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openBook('rasho')
  await app.reader.sound.toggle.click()
  await app.speech.system.click()
  await expect.poll(async () => system(await app.heard())).toBeGreaterThan(0)
  await app.reader.sound.toggle.click()
  await expect(app.reader.sound.open).toContainText(text('sound', 'system'))
  await app.reader.sound.toggle.click()
  await expect(app.speech.ask).toBeHidden()
  expect(services.count.said).toBe(0)
  await app.reader.sound.toggle.click()
  await app.reader.sound.open.click()
  await app.reader.sound.setup.click()
  await expect(app.settings.model('speech')).toHaveAttribute('data-model', 'system')
})

test('连续播放时没有网：停在那一句，说为什么，可以用系统朗读接着听', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.openBook('rasho')
  services.down = true
  await app.reader.sound.toggle.click()
  await app.speech.ai.click()
  await expect(app.toast).toContainText(text('player', 'speech.stuck', { why: text('player', 'speech.why.offline') }))
  await expect(app.reader.sound.bar).toHaveAttribute('data-state', 'paused')
  expect(await app.heard()).toEqual([])
  await app.undo.click()
  await expect.poll(async () => system(await app.heard())).toBeGreaterThan(1)
})

test('只听一句；念得不对可以重新念，也能换回去', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await app.openBook('rasho')
  await reader.turnTo('c001-0001')
  services.pace = 0.08
  await reader.word('c001-0001', 0).click()
  await app.speech.ai.click()
  await expect.poll(async () => voiced(await app.heard())).toBeGreaterThan(0)
  await reader.sound.toggle.click()
  const before = services.said.filter((s) => s.input === 'ある日の暮方の事である。').length
  expect(before).toBe(1)
  await reader.menu('Redo')
  await expect(app.toast).toContainText(text('player', 'speech.redone'))
  expect(services.said.filter((s) => s.input === 'ある日の暮方の事である。')).toHaveLength(2)
  await app.undo.click()
  await expect(app.toast).toBeHidden()
})

test('生成一章：先说清楚多少钱，做完以后整章都有，再来一次不用花钱', async ({ app, page, services }) => {
  test.slow()
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  const reader = await app.openBook('rasho')
  services.pace = 0.08
  await reader.sound.open.click()
  await reader.sound.chapter.click()
  await expect(app.prepare.kind('speech')).toHaveAttribute('data-state', 'on')
  await expect(app.prepare.sum).toContainText('美元')
  const left = Number(await app.prepare.sum.getAttribute('data-id'))
  expect(left).toBeGreaterThan(0)
  await app.prepare.start.click()
  await reader.openSound()
  await expect(reader.sound.panel).toContainText(text('sound', 'spoken', { count: String(left), total: String(left) }), { timeout: 40_000 })
  await expect(reader.sound.chapter).toContainText(text('sound', 'chapter.readyDetail'))
  expect(services.count.said).toBe(left)
  await reader.sound.chapter.click()
  await expect(app.prepare.sum).toHaveAttribute('data-id', '0')
  await expect(app.prepare.start).toBeDisabled()
  await app.prepare.more.click()
  await app.prepare.againSpeech.click()
  await expect(app.prepare.sum).toHaveAttribute('data-id', String(left))
  await expect(app.prepare.sum).toContainText('预计另付')
  await expect(app.prepare.start).toHaveText(text('prepare', 'again.start.speech'))
  await app.prepare.cancel.click()
  expect(services.count.said).toBe(left)

  // 整章在一个文件里，断网也能一句接一句
  services.down = true
  await reader.sound.toggle.click()
  await expect.poll(async () => voiced(await app.heard())).toBe(1)
  await page.waitForTimeout(2500)
  // 只在开头放了一次，中间没有重新开始
  expect(voiced(await app.heard())).toBe(1)
  await expect(reader.sound.bar).toHaveAttribute('data-state', 'playing')
  await reader.sound.toggle.click()

  // 移除书时问存着的要不要留着
  await app.start()
  await app.shelf.menu('rasho', 'Remove')
  await expect(app.removing.dialog).toBeVisible()
  await app.removing.stored('drop').click()
  await app.removing.submit.click()
  await expect(app.shelf.book('rasho')).toHaveCount(0)
  await app.undo.click()
  await app.shelf.menu('rasho', 'Remove')
  // 撤销应恢复付费内容，第二次移除仍需确认。
  await expect(app.removing.dialog).toBeVisible()
  await app.removing.submit.click()
  await expect(app.shelf.book('rasho')).toHaveCount(0)
})

test('选声音不合成，独立试听不改默认，已存的样音可复用；书可单独选声音', async ({ app, services }) => {
  await app.start()
  await app.connect('openrouter', GOOD.openrouter)
  await app.settings.go('models')
  await app.settings.model('speech').click()
  await app.settings.voice.click()
  await app.speech.voice('Puck').click()
  await app.speech.voice('Kore').click()
  await app.speech.voice('Puck').click()
  expect(services.count.said).toBe(0)
  await app.speech.trial('Puck').click()
  await app.speech.ai.click()
  await expect.poll(async () => voiced(await app.heard())).toBe(1)
  await app.speech.trial('Kore').click()
  await expect.poll(async () => voiced(await app.heard())).toBe(2)
  await expect(app.speech.voice('Puck').getByRole('radio')).toBeChecked()
  await expect(app.speech.trial('Puck')).toHaveAttribute('data-state', 'cached')
  await app.speech.trial('Puck').click()
  await expect.poll(async () => voiced(await app.heard())).toBe(3)
  expect(services.said.map((s) => s.voice)).toEqual(['Puck', 'Kore'])
  await app.speech.voicesClose.click()
  await expect(app.settings.dialog).toContainText('Puck')

  const reader = await app.openBook('rasho')
  await reader.sound.open.click()
  await expect(reader.sound.pickVoice).toContainText('Puck')
  await reader.sound.pickVoice.click()
  await app.speech.voice('Charon').click()
  await app.speech.voicesClose.click()
  await reader.openSound()
  await expect(reader.sound.pickVoice).toContainText('Charon')
  await app.undo.or(reader.sound.pickVoice).first().waitFor()
})
