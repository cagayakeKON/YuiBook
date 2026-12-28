import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ids } from '@yuibook/web/src/testids.ts'
import { UPDATES } from '../fakes/hosts.ts'
import type { Net } from '../fakes/net.ts'
import { GOOD } from '../fakes/services.ts'
import { sentencesIn } from '../fakes/writer.ts'
import { counted, file } from '../files/rain.ts'
import { from as startOf, withSound } from '../windows/heard.ts'
import { type Device, expect, SOON, test } from '../windows/world.ts'
import { type Built, builds, Home, isolation } from './home.ts'

const LONG = { timeout: 90_000 }
const FEED = '/windows-update.json'
let home: Home
const { from, to, fileOf, feedOf } = builds()

test.beforeAll(async () => {
  test.skip((await isolation()) === null, '这里装会写进用户自己的注册表')
})
test.beforeEach(async () => {
  home = new Home()
  await home.check()
  expect(await home.install(fileOf(from))).toBe(0)
})
test.afterEach(async () => {
  await home?.close()
})

const publish = (net: Net, built: Built, change: Record<string, unknown> = {}) => {
  const feed = { ...JSON.parse(feedOf(built)), ...change }
  net.hosted.set(FEED, { body: JSON.stringify(feed) })
  net.hosted.set(`/${feed.installer}`, { path: fileOf(built) })
}
const hashOf = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
const installed = () => hashOf(join(home.folder, 'resources/app.asar'))
const updating = ({ page }: Device) => {
  const panel = page.getByTestId(ids.pwa.updatePanel)
  return { panel, stage: panel.locator('[data-state]'), check: panel.getByTestId(ids.pwa.check), apply: panel.getByTestId(ids.pwa.apply), later: panel.getByTestId(ids.pwa.later) }
}
/** 开始下载时应用自己会弹出一扇窗。按 Esc 是“以后再说”，同一版今天不再弹 */
async function calm({ page }: Device) {
  const asking = page.getByTestId(ids.pwa.updateDialog)
  await page.waitForTimeout(400)
  if (await asking.isVisible()) await page.keyboard.press('Escape')
  await expect(asking).toBeHidden()
}
async function settings(device: Device) {
  await calm(device)
  await device.app.settings.go('updates')
  const now = updating(device)
  await expect(now.panel).toBeVisible()
  return now
}
async function ready(device: Device) {
  const now = await settings(device)
  await now.check.click()
  await calm(device)
  await expect(now.stage).toHaveAttribute('data-state', 'ready', LONG)
  await calm(device)
  return now
}
/** 装好以后安装程序自己打开新版。这里没法给它接上测试的代理，所以要接着测上网的，先不让它自己打开 */
const alone = ({ electron }: Device) =>
  electron.evaluate(() => {
    const processes = process.getBuiltinModule('node:child_process')
    const real = processes.spawn
    processes.spawn = ((file: string, args: string[], options: object) =>
      real(
        file,
        args.filter((a) => a !== '--force-run'),
        options,
      )) as typeof real
    process.getBuiltinModule('node:module').syncBuiltinESMExports()
  })
async function apply(device: Device) {
  const now = updating(device)
  const gone = device.electron.waitForEvent('close', LONG).then(
    () => '',
    async () => `没有退出：${await now.stage.getAttribute('data-state')} ${await now.panel.innerText()}`,
  )
  await now.apply.click()
  expect(await gone).toBe('')
}
const done = (built: Built) => expect.poll(async () => (await home.registry()).version, LONG).toBe(built.versionName)

/** 正在放哪一句，录音放到第几秒 */
const heard = ({ page }: Device) =>
  page.evaluate(() => ({
    sentence: document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id') ?? '',
    at: Math.max(0, ...(window as unknown as { sounds: HTMLAudioElement[] }).sounds.map((el) => el.currentTime)),
  }))
const watch = (device: Device) =>
  device.page.addInitScript(() => {
    const sounds: HTMLAudioElement[] = []
    Object.assign(window, { sounds })
    window.Audio = new Proxy(window.Audio, {
      construct(Real) {
        const el = new Real()
        sounds.push(el)
        return el
      },
    })
  })

test('从旧版更新到新版：装好以后自己打开；断网重开，书、笔记和停住的录音位置都在，要自己点才接着放', async ({ open, net }) => {
  const first = await open({ installed: home, sound: 'real' })
  const { app, page } = first
  await watch(first)
  await app.start()
  const id = await withSound(first)
  await app.reader.seeDetails('c001-0002', 0)
  await app.reader.menu('Note')
  await app.reader.note.fill('更新以前写的笔记')
  await app.reader.note.blur()
  await expect(page.locator('[data-testid="reader-sentence"][data-noted="true"]')).toHaveCount(1)
  const noted = await page.locator('[data-testid="reader-sentence"][data-noted="true"]').getAttribute('data-id')
  await app.reader.tapTo('onward')
  await app.reader.word('c001-0003', 0).click()
  await expect.poll(async () => (await heard(first)).at, SOON).toBeGreaterThan(startOf(3) + 0.3)
  await app.reader.toggleSound()
  await expect(app.reader.root).not.toHaveAttribute('data-playback', 'playing')
  const stopped = await heard(first)
  await app.reader.back.click()

  publish(net, to)
  await ready(first)
  expect(net.to(UPDATES).map((s) => s.path)).toContain(`/${to.installer}`)
  await apply(first)
  await done(to)
  expect(installed()).toBe(to.asarSha256)
  // 安装程序自己把新版打开。它没有接在测试的代理上，看到起来了就结束
  await expect.poll(async () => (await home.running()).length, LONG).toBeGreaterThan(2)
  await home.stop()

  const second = await open({ installed: home, offline: true, sound: 'real' })
  expect(await second.electron.evaluate(({ app }) => app.getVersion())).toBe(to.versionName)
  await watch(second)
  await second.app.openBook(id)
  await expect(second.app.reader.root).toHaveAttribute('data-state', 'ready')
  await expect(second.app.reader.sentence(noted ?? '')).toHaveAttribute('data-noted', 'true')
  await second.page.waitForTimeout(800)
  await expect(second.app.reader.root).not.toHaveAttribute('data-playback', 'playing')
  await second.app.reader.toggleSound()
  await expect(second.app.reader.root).toHaveAttribute('data-playback', 'playing')
  await expect.poll(async () => (await heard(second)).at, SOON).toBeGreaterThan(1)
  const again = await heard(second)
  console.log('停在', stopped, '更新以后从这里接着放', again)
  expect(again.sentence).toBe(stopped.sentence)
  await second.app.start()
  await expect((await settings(second)).panel).toContainText(to.versionName)
})

test('在书里更新：打开的还是那本书、那一处，录音停在原来的那一秒，点了接着放', async ({ open, net }) => {
  const first = await open({ installed: home, sound: 'real' })
  await watch(first)
  await first.app.start()
  const id = await withSound(first)
  await first.app.reader.tapTo('onward')
  await first.app.reader.word('c001-0004', 0).click()
  await expect.poll(async () => (await heard(first)).at, SOON).toBeGreaterThan(startOf(3) + 0.5)
  await first.app.reader.toggleSound()
  await expect(first.app.reader.root).not.toHaveAttribute('data-playback', 'playing')
  const stopped = await heard(first)
  // 从声音面板进设置，书还开在下面
  await first.app.reader.openSound()
  await first.page.getByTestId(ids.sound.speechSetup).click()
  await first.app.settings.section('updates').click()
  const before = new URL(first.page.url()).pathname
  publish(net, to)
  const now = updating(first)
  await now.check.click()
  await expect(now.stage).toHaveAttribute('data-state', 'ready', LONG)
  await calm(first)
  await alone(first)
  await apply(first)
  await done(to)

  const second = await open({ installed: home, offline: true, sound: 'real' })
  await expect.poll(() => new URL(second.page.url()).pathname, SOON).toBe(before)
  if (!before.startsWith('/read/')) {
    await second.app.nav.shelf.click()
    await second.app.shelf.book(id).click()
  }
  const { reader } = second.app
  await expect(reader.root).toHaveAttribute('data-state', 'ready')
  await second.page.waitForTimeout(800)
  await expect(reader.root).not.toHaveAttribute('data-playback', 'playing')
  await reader.toggleSound()
  await expect(reader.root).toHaveAttribute('data-playback', 'playing')
  await expect.poll(() => second.page.evaluate(() => document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id'))).toBe(stopped.sentence)
  console.log('更新前的画面', before, '停在', stopped)
  await reader.toggleSound()
})

test('不该装的都不装：旧版、哈希不对、别人签的、清单不对；下载断了接着下，点了以后再说就先不装', async ({ open, net }) => {
  const device = await open({ installed: home })
  const now = await settings(device)
  const check = async (stage: string | RegExp) => {
    await now.check.click()
    await expect(now.stage).toHaveAttribute('data-state', stage, LONG)
    await calm(device)
  }
  await check('current')
  publish(net, from)
  await check('current')
  publish(net, from, { versionName: '0.0.9', installer: 'YuiBook-Test-Setup-0.0.9.exe' })
  await check('current')
  expect(net.to(UPDATES).filter((s) => s.path.endsWith('.exe'))).toEqual([])

  publish(net, to, { sha256: 'a'.repeat(64) })
  await check('invalid')
  publish(net, to, { appId: 'app.yuibook.desktop' })
  await check('invalid')
  // 别人签的程序，哈希和清单写的一样也不行
  const other = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  net.hosted.set(FEED, { body: JSON.stringify({ ...JSON.parse(feedOf(to)), versionName: '0.3.0', installer: 'YuiBook-Test-Setup-0.3.0.exe', sizeBytes: readFileSync(other).length, sha256: hashOf(other) }) })
  net.hosted.set('/YuiBook-Test-Setup-0.3.0.exe', { path: other })
  await check('invalid')
  expect(installed()).toBe(from.asarSha256)

  publish(net, to)
  net.hosted.set(`/${to.installer}`, { path: fileOf(to), cut: 40_000_000 })
  await check('failed')
  publish(net, to)
  net.seen = []
  await ready(device)
  const again = net.to(UPDATES, `/${to.installer}`)
  expect(again).toHaveLength(1)
  expect(Number(/bytes=(\d+)-/.exec(again[0]?.headers.range ?? '')?.[1])).toBeGreaterThan(1_000_000)
  await device.quit()
  expect(installed()).toBe(from.asarSha256)
  expect((await home.registry()).version).toBe(from.versionName)
})

test('正在编辑时不装；下载好的安装包被换掉也不装；安装程序刚起来就没了，旧版照样能用；装到一半没了，重装以后书都在', async ({ open, net }) => {
  const first = await open({ installed: home })
  publish(net, to)
  const now = await ready(first)
  // 画面上有一处填到一半、还没有保存的
  await first.page.evaluate(() => {
    const input = document.body.appendChild(document.createElement('textarea'))
    input.value = '还没保存'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await now.apply.click()
  await expect(now.stage).toHaveAttribute('data-state', 'blocked', LONG)
  await first.page.evaluate(() => document.querySelector('body > textarea')?.remove())

  const stored = join(home.data, 'updates', `${to.versionName}-${to.sha256}.exe`)
  expect(existsSync(stored)).toBe(true)
  writeFileSync(stored, 'not the installer any more')
  await now.apply.click()
  await expect(now.stage).toHaveAttribute('data-state', 'invalid', LONG)
  await now.check.click()
  await expect(now.stage).toHaveAttribute('data-state', 'ready', LONG)
  await calm(first)
  // 安装程序刚起来就被结束：旧版一个文件都没动，下次打开说没有装成
  await first.electron.evaluate(() => {
    const processes = process.getBuiltinModule('node:child_process')
    const real = processes.spawn
    processes.spawn = ((file: string, args: string[], options: object) => {
      const child = real(file, args, options)
      child.once('spawn', () => child.kill())
      return child
    }) as typeof real
    process.getBuiltinModule('node:module').syncBuiltinESMExports()
  })
  await apply(first)
  expect(installed()).toBe(from.asarSha256)
  // 不让它一打开又下载好，才看得到上次的结果
  net.hosted.clear()
  const second = await open({ installed: home, offline: true })
  await expect((await settings(second)).stage).toHaveAttribute('data-state', /cancelled|offline/)
  await second.app.nav.shelf.click()
  await expect(second.app.shelf.root).toBeVisible()
  const books = await second.app.shelf.books.count()
  expect(books).toBeGreaterThan(0)
  await second.quit()

  // 旧的删到一半、新的还没有放好时断了：程序不完整，书都在，再运行一次安装程序就好
  const half = await home.interrupt(fileOf(to))
  console.log('装到一半停下时程序', half ? '还在' : '已经不在')
  expect(await home.install(fileOf(to))).toBe(0)
  expect(installed()).toBe(to.asarSha256)
  const third = await open({ installed: home, offline: true })
  expect(await third.electron.evaluate(({ app }) => app.getVersion())).toBe(to.versionName)
  expect(await third.app.shelf.books.count()).toBe(books)
  await third.quit()
})

test('更新时有任务：在途的付费请求收完才走，自己停下的还停着，换了新版也不重复问', async ({ open, net, services }) => {
  const first = await open({ installed: home })
  const { app, page } = first
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(counted()))
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  await app.start()
  publish(net, to)
  const now = await ready(first)
  // 可能在下载时已经推迟，也可能离开更新页回到书架才提示。只处理真实弹出的这一版。
  const prompt = page.getByTestId(ids.pwa.updateDialog)
  await page.addLocatorHandler(prompt, () => prompt.getByTestId(ids.pwa.later).click(), { times: 1 })
  await app.start()
  await app.shelf.menu(id, 'Prepare')
  await expect(app.prepare.chapter('c003').getByRole('checkbox')).toBeEnabled()
  await app.prepare.quick('all').click()
  await app.prepare.speed('fast').click()
  services.thinking = 4000
  await app.prepare.start.click()
  const asked = () => services.chats.map(sentencesIn).filter((s) => s.length)
  await expect.poll(() => asked().length, SOON).toBeGreaterThan(0)
  await app.jobs.entry.click()
  await app.jobs.row('running').getByTestId(ids.jobs.pause).click()
  await expect(app.jobs.row('paused')).toHaveCount(1, SOON)
  await app.jobs.close.click()
  await app.settings.go('updates')
  await alone(first)
  const sent = asked().length
  expect(sent).toBeGreaterThan(0)
  const gone = first.electron.waitForEvent('close', LONG)
  await now.apply.click()
  await gone
  await done(to)
  await page.close().catch(() => undefined)

  services.thinking = 0
  const second = await open({ installed: home })
  await second.app.start()
  await second.app.jobs.entry.click()
  await expect(second.app.jobs.row('paused')).toHaveCount(1, SOON)
  await expect(second.app.jobs.row('running').or(second.app.jobs.row('waiting'))).toHaveCount(0, LONG)
  await expect(second.app.jobs.row('failed')).toHaveCount(0)
  await second.app.jobs.row('paused').getByTestId(ids.jobs.resume).click()
  await expect(second.app.jobs.row('paused')).toHaveCount(0, LONG)
  await expect(second.app.jobs.row('running').or(second.app.jobs.row('waiting'))).toHaveCount(0, LONG)
  const all = asked().flat()
  expect(
    all.filter((s, i) => all.indexOf(s) !== i),
    '每一句只付一次钱',
  ).toEqual([])
  for (let n = 0; n < 48; n++) for (const start of [100, 200, 300]) expect(all).toContain(`${start + n}番目の駅で、旅人は静かに雨を見ていた。`)
})
