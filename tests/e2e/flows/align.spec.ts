import { type FakeServices, GOOD } from '../../fakes/services.ts'
import { recording, spoken } from '../../files/recording.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

/** 填上一把密钥，回到原来的地方 */
async function addKey(app: App, service: 'openrouter' | 'deepgram') {
  await app.settings.key(service).enter.click()
  await app.settings.typeKey.fill(GOOD[service])
  await app.settings.connect.click()
  await expect(app.settings.key(service).row).toHaveAttribute('data-state', 'on')
}
/** 先在设置里填好密钥，再给《羅生門》配上录音，没有歌词 */
async function ready(app: App, services: FakeServices, keys: readonly ('openrouter' | 'deepgram')[] = ['deepgram']) {
  const { file, words, starts } = await spoken()
  services.speech = words
  if (keys.length) {
    await app.start()
    await app.settings.go('keys')
    for (const k of keys) await addKey(app, k)
  }
  await app.start('/read/rasho')
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles(file)
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
  await app.reader.openSound()
  return starts
}
const last = async (app: App) => (await app.heard()).at(-1) ?? ''

test('只有录音，用 AI 对齐：做完以后点哪句就从哪句播放，关掉再打开还在', async ({ app, services }) => {
  // 要打开三次应用，iPad 的内核里光是打开就要十几秒
  test.slow()
  const starts = await ready(app, services)
  await expect(app.align.row).toHaveAttribute('data-state', 'ready')
  await app.align.row.click()
  // 花多少、要多久、什么会发出去，开始以前都说清楚
  await expect(app.align.dialog).toContainText('大约')
  await expect(app.align.dialog).toContainText('Deepgram')
  expect(services.count.heard).toBe(0)
  await app.align.start.click()
  await expect(app.align.dialog).toBeHidden()
  await app.reader.openSound()
  await expect(app.reader.sound.voice('recording')).toContainText('6 句都已和正文对齐')
  await expect(app.align.row).toHaveCount(0)
  expect(services.count).toEqual({ heard: 1, asked: 0, said: 0 })

  await app.reopen()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.sentence('c001-0004').click()
  await app.reader.listenAction.click()
  await expect.poll(async () => Number((await last(app)).replace('录音 ', ''))).toBeCloseTo(starts[3] ?? 0, 0)
})
test('没有密钥：从这里去填，填好回到这里就能开始', async ({ app, page, services }) => {
  await ready(app, services, [])
  await app.align.row.click()
  await expect(app.align.notice).toContainText('Deepgram')
  await expect(app.align.start).toHaveCount(0)
  await app.align.goKey.click()
  await addKey(app, 'deepgram')
  if ((page.viewportSize()?.width ?? 0) < 600) {
    await expect(app.settings.dialog).toHaveCount(0)
    await expect(app.settings.page).toBeVisible()
    await app.settings.back.click()
  } else {
    await expect(app.settings.dialog).toBeVisible()
    await app.settings.close.click()
  }
  await expect(app.settings.root).toBeHidden()
  await expect(app.align.notice).toContainText(text('sound', 'align.noAsk'))
  await expect(app.align.assist).toHaveAttribute('data-state', 'off')
  await app.align.start.click()
  await app.reader.openSound()
  await expect(app.reader.sound.voice('recording')).toContainText('6 句都已和正文对齐')
})
test('没有额度就停下，说明原因；加上额度再继续', async ({ app, services }) => {
  services.poor = true
  await ready(app, services, ['deepgram', 'openrouter'])
  await app.align.row.click()
  await expect(app.align.notice).toHaveCount(0)
  await expect(app.align.assist).toHaveAttribute('data-state', 'free')
  await app.align.assist.click()
  await expect(app.align.start).toHaveText(text('sound', 'align.startAssisted'))
  await app.align.cancel.click()
  await app.reader.openSound()
  await app.align.row.click()
  await expect(app.align.assist).toHaveAttribute('data-state', 'free')
  await app.align.start.click()
  await app.reader.openSound()
  await expect(app.align.row).toHaveAttribute('data-state', 'stopped')
  await app.align.row.click()
  await expect(app.jobs.notice).toContainText(text('jobs', 'stop.credit', { service: 'Deepgram' }))
  services.poor = false
  await app.jobs.recover('deepgram.credit').click()
  await expect(app.jobs.row('done')).toBeVisible()
  await expect(app.jobs.row('done')).toContainText('已花')
})
test('识别到一半关掉，下次打开自己接着做', async ({ app, services }) => {
  test.slow()
  services.slow = true
  await ready(app, services)
  await app.align.row.click()
  await app.align.start.click()
  await app.reader.openSound()
  await expect(app.align.row).toHaveAttribute('data-state', 'running')
  await expect(app.align.row).toContainText('看任务')
  await expect(app.reader.sound.voice('recording')).not.toContainText('可以用 AI 对齐')
  await expect.poll(() => services.count.heard).toBe(1)
  // Playwright 将请求截在发送前，WebKit 此时没有上传完成事件。两种情况都必须明确标出识别。
  await expect(app.align.row).toContainText('识别后在本机与正文比对')
  await app.align.row.click()
  await expect(app.jobs.stage('align/rasho')).toHaveAttribute('data-stage', 'recognize')
  await expect(app.jobs.stage('align/rasho')).toHaveText(/^(正在识别语音|正在等 1 段语音识别结果)$/)
  await expect(app.jobs.progress('align/rasho')).toContainText('已识别 0 / 1 段')
  await expect(app.jobs.progress('align/rasho')).not.toContainText('%')
  services.slow = false
  await app.reopen()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.openSound()
  await expect(app.reader.sound.voice('recording')).toContainText('6 句都已和正文对齐')
})
test('切不开的录音，在花钱以前就说', async ({ app, services }) => {
  await ready(app, services)
  await app.reader.openSound()
  await app.reader.sound.replace.click()
  await app.recording.sound.setInputFiles(recording('my.ogg', 'OggS'))
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
  await app.reader.openSound()
  await app.align.row.click()
  await expect(app.align.notice).toContainText('M4B')
  await expect(app.align.start).toBeDisabled()
  await app.align.cancel.click()
  expect(services.count.heard).toBe(0)
})
test('不是这本书的录音：停下来说明白；识别过的不再花钱，也不再发', async ({ app, services }) => {
  await ready(app, services)
  services.speech = [...'今日の天気は晴れのち曇りです明日の降水確率は十パーセントです'].map((word, i) => ({ word, from: i, to: i + 1 }))
  await app.align.row.click()
  await app.align.start.click()
  await app.reader.openSound()
  await expect(app.align.row).toHaveAttribute('data-state', 'stopped')
  await app.align.row.click()
  await expect(app.jobs.row('failed')).toContainText('没有找到这本书的内容')
  await app.jobs.cancel()
  await app.jobs.close.click()
  await app.reader.openSound()
  await app.align.row.click()
  await expect(app.align.dialog).toContainText(text('sound', 'align.costNone'))
  await expect(app.align.dialog).toContainText(text('sound', 'align.sentNone'))
  expect(services.count.heard).toBe(1)
})
