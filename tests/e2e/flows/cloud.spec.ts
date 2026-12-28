import type { BrowserContext } from '@playwright/test'
import { file } from '../../files/rain.ts'
import { large } from '../../files/recording.ts'
import { two } from '../accounts.ts'
import type { App } from '../pages/app.ts'
import { expect, test, text } from '../test.ts'

// 每条都开两台设备，各有各的数据，只有服务器是同一个
test.describe.configure({ timeout: 90_000 })
/** 传过去、拿过来要一点时间 */
const SOON = { timeout: 25_000 }

const last = async (app: App) => (await app.heard()).at(-1)
/** 导入小书，返回它的编号 */
async function importBook(app: App): Promise<string> {
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  return decodeURIComponent(new URL(app.page.url()).pathname.split('/').at(-1) ?? '')
}
/** 配上 9 MB 的录音 */
async function record(app: App) {
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles(large())
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
}
const offline = (context: BrowserContext) => context.route('**/api/**', (route) => route.abort())

test('一台导入的书，另一台上直接出现，打开就能读；断网以后每一章都还在', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await importBook(app)
  await expect(other.shelf.book(id)).toBeVisible(SOON)
  // 只有正文，没有大的录音：封面上什么都不多
  await expect(other.shelf.cloudBadge(id)).toHaveCount(0)
  await other.openBook(id)
  await expect(other.reader.sentence('c002-0001')).toBeVisible()
  // 其余的在后面慢慢拿，拿完了断网也能读
  const context = other.page.context()
  await expect(async () => {
    await offline(context)
    try {
      await other.reopen()
      await other.reader.goTo('c004')
      await expect(other.reader.sentence('c004-0001')).toBeVisible({ timeout: 1500 })
    } finally {
      await context.unroute('**/api/**')
      await other.reopen()
    }
  }).toPass({ ...SOON, intervals: [1000] })
  await close()
})
test('录音还在云端：封面角上能下载，不下载也能听；下载好了断网也能听', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await importBook(app)
  await record(app)
  await expect(other.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'away', SOON)
  await expect(other.shelf.cloudText(id)).toHaveText(/^正文可读 · 下载录音 9(\.\d)?\sMB$/)
  // 自己这台上有，不显示
  await app.start()
  await expect(app.shelf.book(id)).toBeVisible()
  await expect(app.shelf.cloudBadge(id)).toHaveCount(0)

  const reader = await other.openBook(id)
  await reader.toggleSound()
  await expect.poll(() => last(other), SOON).toMatch(/^录音 /)
  await reader.toggleSound()

  await other.start()
  await other.shelf.menu(id, 'Download')
  await expect(other.shelf.cloudBadge(id)).toHaveCount(0, SOON)
  await expect(other.shelf.cloudText(id)).toHaveCount(0)
  await offline(other.page.context())
  await other.openBook(id)
  const before = (await other.heard()).length
  await reader.toggleSound()
  await expect.poll(async () => (await other.heard()).slice(before).join()).toMatch(/^录音 /)
  await reader.toggleSound()

  // 恢复网络，两种本机地址都被媒体后端拒绝时，已下载的录音仍可从本账号在线播放。
  await other.page.context().unroute('**/api/**')
  await other.page.evaluate(() => {
    const play = Audio.prototype.play
    const attempts: string[] = []
    Object.assign(window, { attempts })
    Audio.prototype.play = function () {
      if (this.src.startsWith('data:')) return play.call(this)
      if (this.src.startsWith('blob:') || new URL(this.src).pathname.startsWith('/__yuibook_audio/')) {
        attempts.push('local')
        return Promise.reject(new DOMException('test', 'NotSupportedError'))
      }
      attempts.push(new URL(this.src).pathname)
      return play.call(this)
    }
  })
  const heard = (await other.heard()).length
  await reader.toggleSound()
  await expect.poll(async () => (await other.heard()).slice(heard).join()).toMatch(/^录音 /)
  const attempts = await other.page.evaluate(() => (window as Window & { attempts?: string[] }).attempts)
  expect(attempts?.[0]).toBe('local')
  expect(attempts?.at(-1)).toMatch(/^\/api\/files\/listen\//)
  await close()
})
test('下载到一半断了：变红，点一下接着下，不从头来', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await importBook(app)
  await record(app)
  await expect(other.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'away', SOON)
  const parts: string[] = []
  let broken = true
  await other.page.context().route('**/api/files/parts/**', (route) => {
    parts.push(route.request().url())
    return broken && parts.length > 1 ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.continue()
  })
  // 手快连点两下，是要下载，不是下载了又暂停
  await other.shelf.cloudBadge(id).dblclick()
  await expect(other.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'bad', SOON)
  await expect(other.shelf.cloudText(id)).toHaveText(text('shelf', 'cloud.stopped'))
  broken = false
  const [first] = parts
  parts.length = 0
  await other.shelf.cloudBadge(id).click()
  await expect(other.shelf.cloudBadge(id)).toHaveCount(0, SOON)
  expect(parts).not.toContain(first)
  await close()
})
test('移除了的书能从云端彻底删掉，另一台上的内容也没有了；书架上的不给删', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await importBook(app)
  await app.start()
  await expect(other.shelf.book(id)).toBeVisible(SOON)
  await app.settings.go('account')
  await app.account.cloud.click()
  await expect(app.account.cloudUsed).toContainText('GB')
  await expect(app.account.cloudBook(id)).toBeVisible(SOON)
  await expect(app.account.cloudDelete(id)).toHaveCount(0)
  await app.settings.dismiss()
  await app.shelf.menu(id, 'Remove')
  await expect(other.shelf.book(id)).toHaveCount(0, SOON)
  await app.settings.go('account')
  await app.account.cloud.click()
  await app.account.cloudDelete(id).click()
  await expect(app.account.cloudDialog).toContainText('雨の本')
  await app.account.cloudSubmit.click()
  await expect(app.account.cloudBook(id)).toHaveCount(0, SOON)
  await other.settings.go('account')
  await other.account.cloud.click()
  await expect(other.account.cloudUsed).toBeVisible()
  await expect(other.account.cloudBook(id)).toHaveCount(0, SOON)
  await close()
})
test('云端余量低只提醒，离线显示未知，恢复后可核实', async ({ app, browser }) => {
  const { close } = await two(app, browser)
  let used = 19
  const page = app.page
  await page.route('**/api/files/space', (route) => (used < 0 ? route.abort() : route.fulfill({ json: { used: used * 1024 ** 3, limit: 20 * 1024 ** 3 } })))
  await app.settings.go('account')
  await app.account.cloud.click()
  await expect(app.account.notice).toContainText(text('account', 'cloud.near'))
  await expect(app.account.notice).not.toContainText(text('account', 'cloud.fullLead'))
  await expect(app.account.cloudUsed).toContainText(text('account', 'cloud.left', { size: '1 GB' }))
  await app.settings.back.click()
  used = -1
  await app.account.cloud.click()
  await expect(app.account.cloudUsed).toContainText(text('account', 'cloud.offline'))
  await expect(app.account.notice).toHaveCount(0)
  used = 17
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(app.account.cloudUsed).toContainText(text('account', 'cloud.left', { size: '3 GB' }))
  await expect(app.account.notice).toHaveCount(0)
  await close()
})

test('云端放不下了：手机点红字直接到云端空间，宽屏顺着齿轮的红点走到，任务里也说原因，书签照常同步', async ({ app, browser }) => {
  const { other, close } = await two(app, browser)
  const id = await importBook(app)
  await expect(other.shelf.book(id)).toBeVisible(SOON)
  // 还剩 1 MB，复查时也放不下 9 MB 的录音，但书签仍可同步。
  const limit = 20 * 1024 ** 3
  await app.page.context().route('**/api/files/space', (route) => route.fulfill({ json: { used: limit - 1024 ** 2, limit } }))
  await app.page.context().route('**/api/files/save', (route) => ((route.request().postDataJSON() as { size: number }).size < 1_000_000 ? route.continue() : route.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ problem: 'full' }) })))
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles(large())
  await app.recording.submit.click()
  await app.reader.goTo('c003')
  await app.reader.bookmarks.toggle.click()
  await expect(app.reader.bookmarks.toggle).toHaveAttribute('aria-pressed', 'true')
  // 按应用内的返回键。整页重载会中断尚未写入本机数据库的书签。
  await app.reader.back.click()
  await expect(app.account.full.or(app.settings.alerted)).toBeVisible(SOON)
  if (await app.account.full.isVisible()) await app.account.full.click()
  else {
    await expect(app.settings.open).toHaveAccessibleName(`${text('common', 'nav.settings')} · ${text('account', 'full')}`)
    await app.settings.open.click()
    await expect(app.settings.section('account')).toContainText(text('account', 'full'))
    await app.settings.section('account').click()
    await app.account.cloud.click()
  }
  await expect(app.account.notice).toContainText(text('account', 'full'))
  await app.settings.dismiss()
  await app.jobs.entry.click()
  await expect(app.jobs.notice).toContainText(text('jobs', 'stop.full'))
  await app.jobs.close.click()
  await other.openBook(id)
  await other.reader.openBookmarks()
  await expect(other.reader.bookmarks.items).toHaveCount(1, SOON)
  await app.page.context().unroute('**/api/files/save')
  await app.page.context().unroute('**/api/files/space')
  await close()
})
