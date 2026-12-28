import { goOn, stuck } from '../../fakes/worker.ts'
import { file } from '../../files/rain.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

/** 导入那本小书，做到第二章停在那里，回到书架 */
async function halfway(app: App) {
  await stuck(app.page)
  await app.start()
  await expect(app.jobs.entry).toHaveCount(0)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await expect(app.importing.chapters).toBeVisible()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  await app.reader.back.click()
  await expect(app.jobs.entry).toHaveAttribute('data-state', 'running')
}

test('导入在任务里看得到；暂停以后关掉再打开还是停着，继续就做完', async ({ app, page }) => {
  // 这个流程需要两次冷启动、重新打开阅读器并加载词典。
  test.slow()
  await halfway(app)
  await app.jobs.entry.click()
  await expect(app.jobs.row('running')).toContainText('雨の本')
  // 彩页占第一个目录位置，优先从正文开始。第二次分词处理的是目录第 3 章。
  await expect(app.jobs.row('running')).toContainText('正在为第 3 章分词')
  await expect(app.jobs.row('running')).toContainText('已分词 1 / 4 章 · 25%')
  await app.jobs.pause()
  await expect(app.jobs.row('paused')).toBeVisible()
  await app.jobs.close.click()
  await expect(app.jobs.entry).toHaveAttribute('data-state', 'paused')
  await expect(app.shelf.importing.first()).toHaveText(text('shelf', 'importPaused'))

  await goOn(page)
  await app.reopen()
  await expect(app.jobs.entry).toHaveAttribute('data-state', 'paused')
  // 没有准备好的章里也能接着做
  await app.shelf.read.click()
  await app.reader.goTo('c004')
  await expect(app.reader.preparing).toHaveAttribute('data-state', 'paused')
  await app.reader.back.click()
  await app.jobs.entry.click()
  await app.jobs.resume()
  await expect(app.jobs.rows).toHaveCount(0)
  await app.jobs.close.click()
  await expect(app.jobs.entry).toHaveCount(0)
  await expect(app.shelf.importing).toHaveCount(0)
})

test('取消导入，书也从书架上拿掉；撤销就回来', async ({ app, page }) => {
  await halfway(app)
  await app.jobs.entry.click()
  await app.jobs.cancel()
  await expect(app.jobs.rows).toHaveCount(0)
  await expect(app.toast).toContainText(text('jobs', 'cancelled.import'))
  await app.undo.click()
  await expect(app.jobs.rows).toHaveCount(1)
  await app.jobs.close.click()
  // 有封面图的书，书名在图上，这里只有正文
  await expect(app.shelf.openBook).toContainText('平塚先生が雪を見た')

  await goOn(page)
  await app.reopen()
  await expect(app.jobs.entry).toHaveCount(0)
  await expect(app.shelf.openBook).toContainText('平塚先生が雪を見た')
})

test('几件事因为同一个原因停下，只说一次，能直接去设置', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await app.start()
  await app.jobs.pretend([
    { id: 'align/yume', kind: 'align', bookId: 'yume', state: 'paused', done: 56, total: 100, cost: 2.31, error: 'openrouter.credit' },
    { id: 'align/neko', kind: 'align', bookId: 'neko', state: 'paused', done: 0, total: 80, error: 'openrouter.credit' },
  ])
  await expect(app.jobs.entry).toHaveAttribute('data-state', 'stopped')
  await app.jobs.entry.click()
  await expect(app.jobs.notice).toHaveCount(1)
  await expect(app.jobs.recover('openrouter.credit')).toContainText(text('jobs', 'recover', { count: 2 }))
  await expect(app.jobs.resumeAll).toHaveCount(0)
  await expect(app.jobs.notice).toContainText(text('jobs', 'stop.credit', { service: 'OpenRouter' }))
  const row = app.jobs.item('align/yume')
  await expect(row).toContainText(text('jobs', 'spent', { cost: '2.31' }))
  // 窄屏的菜单和任务名同排，不在书名下为一个按钮单独空出一行。
  await expect
    .poll(async () => {
      const [card, more] = await Promise.all([row.boundingBox(), app.jobs.more('align/yume').boundingBox()])
      return !!card && !!more && more.y - card.y < 36 && more.x + more.width <= card.x + card.width
    })
    .toBe(true)
  await app.jobs.openSettings.click()
  await expect(app.settings.dialog).toHaveCount(0)
  await expect(app.settings.page).toBeVisible()
  await expect(app.settings.key('openrouter').row).toBeVisible()
  await page.goBack()
  await expect(app.settings.root).toHaveCount(0)
  await expect(app.jobs.openSettings).toBeVisible()
  await expect(row).toBeInViewport()
  await app.jobs.openSettings.click()
  await app.nav.favorites.click()
  await expect(app.settings.root).toHaveCount(0)
  await expect(app.jobs.openSettings).toBeHidden()
  await expect(app.favorites.root).toBeVisible()
})

test('同时备份和对齐同一本书，识别进度和字节各自说明，复核时不冒充完成', async ({ app }) => {
  await app.start()
  const align = { id: 'align/yume', kind: 'align', bookId: 'yume', state: 'running', done: 2, total: 100 } as const
  const alignment = { heard: 2, pieces: 90, written: 0, chapters: 10 }
  await app.jobs.pretend([
    { id: 'upload/yume', kind: 'upload', bookId: 'yume', state: 'running', done: 193000000, total: 435000000, activity: { stage: 'upload' } },
    { ...align, activity: { stage: 'recognize', sending: 2, waiting: 1, alignment } },
  ])
  await app.jobs.entry.click()
  await expect(app.jobs.progress('upload/yume')).toHaveText('193 / 435 MB · 44%')
  await expect(app.jobs.stage(align.id)).toHaveText('2 段发往 Deepgram，1 段等识别结果')
  await expect(app.jobs.progress(align.id)).toContainText('已识别 2 / 90 段 · 2%')
  await expect(app.jobs.progress(align.id)).toHaveAttribute('data-percent', '2')
  await app.jobs.pretend([{ ...align, activity: { stage: 'review', index: 3, units: { done: 2, total: 10 }, alignment: { ...alignment, heard: 90, written: 10 } } }])
  await expect(app.jobs.stage(align.id)).toContainText('第 3 章')
  await expect(app.jobs.progress(align.id)).toContainText('已复核 2 / 10 章')
  await expect(app.jobs.progress(align.id)).not.toContainText('%')
  await expect(app.jobs.progress('upload/yume')).toHaveText('193 / 435 MB · 44%')
})
