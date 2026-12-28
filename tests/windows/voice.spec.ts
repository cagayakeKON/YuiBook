import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GOOD } from '../fakes/services.ts'
import { spoken } from '../files/recording.ts'
import { type Device, expect, SOON, test, text } from './world.ts'

const saved = (data: string, end: string) => {
  const home = join(data, 'jobs/guest/ai')
  return existsSync(home) ? readdirSync(home).flatMap((job) => readdirSync(join(home, job)).filter((name) => name.endsWith(`.${end}`))).length : 0
}
/** 界面卡住不动。后台进程照样把付过钱的结果存下来 */
const freeze = ({ page }: Device) =>
  void page
    .evaluate(() => {
      for (const end = Date.now() + 30_000; Date.now() < end; );
    })
    .catch(() => undefined)

test('整章朗读：都念完了、界面还没有收就强行结束，重开直接收下压成一个文件，断网也能一句接一句', async ({ open, services }) => {
  services.pace = 0.08
  services.thinking = 800
  const first = await open()
  await first.app.start()
  await first.app.connect('openrouter', GOOD.openrouter)
  const reader = await first.app.openBook('rasho')
  await reader.openAudioSettings()
  await reader.sound.chapter.click()
  const left = Number(await first.app.prepare.sum.getAttribute('data-id'))
  await first.app.prepare.start.click()
  await expect.poll(() => services.count.said, SOON).toBeGreaterThan(0)
  freeze(first)
  await expect.poll(() => [saved(first.data, 'out'), saved(first.data, 'sent')], SOON).toEqual([left, 0])
  await first.kill()

  const again = await open({ data: first.data })
  await again.app.openBook('rasho')
  await again.app.reader.openSound()
  await expect(again.app.reader.sound.panel).toContainText(text('sound', 'spoken', { count: String(left), total: String(left) }), SOON)
  expect(services.count.said).toBe(left)
  await expect.poll(() => saved(first.data, 'out'), SOON).toBe(0)
  services.down = true
  await again.app.reader.toggleSound()
  await expect.poll(async () => (await again.app.heard()).filter((h) => h.startsWith('AI')).length, SOON).toBe(1)
  await again.page.waitForTimeout(2000)
  // 整章是一个文件，中间没有重新开始
  expect((await again.app.heard()).filter((h) => h.startsWith('AI'))).toHaveLength(1)
})

test('AI 对齐：识别发出去以后强行结束，重开不自动再付一次；点了重试才再识别，对齐以后从那一句放', async ({ open, services }) => {
  const { file, words, starts } = await spoken()
  services.speech = words
  const first = await open()
  await first.app.start()
  await first.app.connect('deepgram', GOOD.deepgram)
  await first.app.openBook('rasho')
  await first.app.reader.openSound()
  await first.app.reader.sound.upload.click()
  await first.app.recording.sound.setInputFiles(file)
  await expect(first.app.recording.status).toContainText('AI 自动对齐')
  await first.app.recording.submit.click()
  services.slow = true
  await first.app.align.start.click()
  await expect.poll(() => services.count.heard, SOON).toBe(1)
  await first.kill()

  services.slow = false
  const again = await open({ data: first.data })
  const failed = again.app.jobs.row('failed')
  await again.app.jobs.entry.click()
  await expect(failed).toHaveCount(1, SOON)
  await expect(failed).toContainText('可能已经计费')
  expect(services.count.heard).toBe(1)
  await failed.getByTestId('jobs-retry-button').click()
  await expect(again.app.jobs.row('done')).toHaveCount(1, SOON)
  expect(services.count.heard).toBe(2)
  await again.app.start('/read/rasho')
  await again.app.reader.sentence('c001-0004').click()
  await again.app.reader.listenAction.click()
  await expect.poll(async () => Number(((await again.app.heard()).at(-1) ?? '').replace('录音 ', '')), SOON).toBeCloseTo(starts[3] ?? 0, 0)
})
