import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { signIn, synced, use } from '../e2e/servers/world.ts'
import { SYNC } from '../fakes/hosts.ts'
import { from, LINES, STEP, withSound } from './heard.ts'
import { type Device, expect, people, SOON, test } from './world.ts'

const run = promisify(execFile)
/** 真的播放器。记下换句和停下的那一刻声音放到了哪里 */
async function real(device: Device) {
  await device.page.addInitScript(() => {
    const here = Object.assign(window, { sounds: [] as HTMLAudioElement[], marks: [] as { what: string; at: number; time: number }[] })
    window.Audio = new Proxy(window.Audio, {
      construct(Real) {
        const el = new Real()
        here.sounds.push(el)
        for (const what of ['pause', 'playing', 'seeked']) el.addEventListener(what, () => here.marks.push({ what, at: el.currentTime, time: performance.now() }))
        return el
      },
    })
    let last = ''
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id') ?? ''
      if (!now || now === last) return
      last = now
      here.marks.push({ what: now, at: here.sounds[0]?.currentTime ?? 0, time: performance.now() })
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-on'], childList: true })
  })
  await device.app.start()
}
type Mark = { what: string; at: number; time: number }
const marks = ({ page }: Device) => page.evaluate(() => (window as unknown as { marks: Mark[] }).marks)
const forget = ({ page }: Device) => page.evaluate(() => ((window as unknown as { marks: Mark[] }).marks.length = 0))
const hide = ({ electron }: Device, on: boolean) => electron.evaluate(({ BrowserWindow }, on) => BrowserWindow.getAllWindows()[0]?.[on ? 'hide' : 'show'](), on)

test('真的播放器：藏到托盘以后照样一句接一句、跨章不停，单句到句末就停，停顿的时间也对', async ({ open }, info) => {
  const device = await open({ sound: 'real' })
  const { app, page } = device
  await real(device)
  await withSound(device)
  await app.reader.tapTo('onward')
  await app.reader.word('c001-0002', 0).click()
  await expect(app.reader.root).toHaveAttribute('data-playback', 'playing')
  await page.waitForTimeout(1000)
  await hide(device, true)
  await expect.poll(async () => (await marks(device)).at(-1)?.what, { timeout: 25_000 }).toMatch(/^c002-0004/)
  const turned = (await marks(device)).filter((m) => m.what.startsWith('c00'))
  // 一句都不少，也不重复
  const expected = [1, 2].flatMap((c) => [1, 2, 3, 4, 5].map((n) => `c00${c}-000${n}`)).slice(1, turned.length + 1)
  expect(turned.map((m) => m.what)).toEqual(expected)
  const late = turned.slice(1).map((m, i) => m.at - from(i + 2))
  await info.attach('换句比声音晚多少秒', { body: JSON.stringify(late) })
  console.log('换句比声音晚', late.map((n) => n.toFixed(3)).join(' '))
  for (const n of late) expect(Math.abs(n)).toBeLessThan(0.4)

  await hide(device, false)
  if ((await app.reader.root.getAttribute('data-playback')) === 'playing') await app.reader.toggleSound()
  await app.reader.tapTo('once')
  await forget(device)
  await app.reader.word('c002-0003', 0).click()
  await hide(device, true)
  await expect.poll(async () => (await marks(device)).filter((m) => m.what === 'pause').length, SOON).toBe(1)
  const stopped = (await marks(device)).findLast((m) => m.what === 'pause')?.at ?? 0
  console.log('单句停在', (stopped - from(8)).toFixed(3), '（和句末差几秒）')
  expect(stopped - from(7)).toBeGreaterThan(STEP - 0.3)
  expect(stopped - from(7)).toBeLessThan(STEP + 0.25)
  await page.waitForTimeout(1200)
  expect((await marks(device)).filter((m) => m.what === 'playing')).toHaveLength(1)

  // 跟读的停顿：停的时间和刚念的那一句差不多长
  await hide(device, false)
  // 单句播完时自动显示的播放条会延迟收起。等收起后再从耳机打开，避免点中退场的按钮。
  await expect(app.reader.sound.bar).toBeHidden()
  await app.reader.tapTo('onward')
  await app.reader.openSound()
  await app.reader.sound.practice('gap').click()
  await app.reader.sound.close.click()
  await forget(device)
  await app.reader.word('c002-0002', 0).click()
  await hide(device, true)
  await expect.poll(async () => (await marks(device)).filter((m) => m.what === 'playing').length, SOON).toBeGreaterThan(2)
  const all = await marks(device)
  const gaps = all.flatMap((m, i) => (m.what === 'pause' ? [(all.slice(i).find((n) => n.what === 'playing')?.time ?? 0) - m.time] : [])).filter((n) => n > 0)
  console.log('停顿', gaps.map((n) => Math.round(n)).join(' '))
  expect(gaps.length).toBeGreaterThan(1)
  for (const n of gaps) expect(Math.abs(n / 1000 - STEP)).toBeLessThan(0.8)
})

test('Windows 自己的媒体控制：看得到书名和句子，播放、暂停、上一句、下一句都管用', { tag: '@alone' }, async ({ open }) => {
  const device = await open({ sound: 'real' })
  const { app, page } = device
  await real(device)
  await withSound(device, 60)
  const press = async (what: 'read' | 'play' | 'pause' | 'next' | 'previous') =>
    JSON.parse((await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('../files/smtc.ps1', import.meta.url)), '-App', 'app.yuibook.desktop.dev', '-Do', what], { encoding: 'utf8' })).stdout) as {
      found: boolean
      done: boolean
      title: string
      artist: string
      status: string
    }
  await app.reader.toggleSound()
  await expect(app.reader.root).toHaveAttribute('data-playback', 'playing')
  await expect.poll(async () => (await press('read')).found, { timeout: 8000 }).toBe(true)
  await expect.poll(() => press('read'), SOON).toMatchObject({ status: 'Playing', title: '音の本', artist: LINES[0] })
  await press('pause')
  await expect(app.reader.root).toHaveAttribute('data-playback', 'paused')
  const now = () => page.evaluate(() => document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id') ?? '')
  await hide(device, true)
  await press('play')
  await expect(app.reader.root).toHaveAttribute('data-playback', 'playing')
  const before = Number((await now()).slice(-4))
  await press('next')
  await press('next')
  await expect.poll(async () => Number((await now()).slice(-4))).toBeGreaterThanOrEqual(before + 2)
  await press('pause')
  await expect(app.reader.root).toHaveAttribute('data-playback', 'paused')
  const at = Number((await now()).slice(-4))
  await press('previous')
  await expect.poll(async () => Number((await now()).slice(-4))).toBe(at - 1)
})

test('没有下载的录音边听边取：不能用 Cookie 时由主进程补上登录，只读要的那一段，网址里没有登录', async ({ open, net }) => {
  await people(net)
  net.noCookies = true
  const enter = async (device: Device) => {
    await use(device.app, SYNC)
    await expect(device.app.server.dialog).toBeHidden(SOON)
    await signIn(device.app, SYNC)
    await device.app.settings.dismiss()
  }
  const one = await open({ sound: 'real' })
  await enter(one)
  // 十分钟，9.6 MB
  const id = await withSound(one, 600)
  await one.app.start()
  await synced(one.app)
  const two = await open({ sound: 'real' })
  await enter(two)
  await real(two)
  await expect(two.app.shelf.root).toBeVisible()
  await expect(two.app.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'away', SOON)
  net.seen = []
  await two.app.openBook(id)
  await two.app.reader.toggleSound()
  await expect(two.app.reader.root).toHaveAttribute('data-playback', 'playing')
  await expect.poll(async () => two.page.evaluate(() => (window as unknown as { sounds: HTMLAudioElement[] }).sounds[0]?.currentTime ?? 0), SOON).toBeGreaterThan(0.8)
  await two.page.evaluate(() => {
    const [el] = (window as unknown as { sounds: HTMLAudioElement[] }).sounds
    if (el) el.currentTime = 540
  })
  await expect.poll(async () => two.page.evaluate(() => (window as unknown as { sounds: HTMLAudioElement[] }).sounds[0]?.currentTime ?? 0), SOON).toBeGreaterThan(541)
  const reads = net.to(SYNC, '/api/files/listen').filter((r) => r.method === 'GET')
  expect(reads.length).toBeGreaterThan(1)
  for (const r of reads) {
    expect(r.path).toMatch(/^\/api\/files\/listen\/[\w-]+\/\d+$/)
    expect(r.status).toBe(206)
    expect(r.headers['x-yuibook-session']).toMatch(/^(?!request$|session-)/)
  }
  // 边听边取，没有把整份下载下来
  await two.app.start()
  await expect(two.app.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'away', SOON)
})

test('三小时的 M4B：点靠后的一句，马上从那里放', async ({ open }, info) => {
  const long = info.outputPath('長い.m4b')
  const made = await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=r=16000:a=0.001', '-t', '10800', '-c:a', 'aac', '-b:a', '32k', '-movflags', '+faststart', long]).then(
    () => true,
    () => false,
  )
  test.skip(!made, '没有 ffmpeg，做不了 M4B')
  const device = await open({ sound: 'real' })
  await real(device)
  const at = (n: number) => 5 + n * 1150
  await withSound(device, long, { name: 'my.lrc', mimeType: '', buffer: Buffer.from(LINES.map((line, i) => `[${String(Math.floor(at(i) / 60)).padStart(2, '0')}:${(at(i) % 60).toFixed(2).padStart(5, '0')}]${line}`).join('\n')) })
  await device.app.reader.tapTo('onward')
  for (const n of [3, 1, 4]) {
    await forget(device)
    const before = await device.page.evaluate(() => performance.now())
    await device.app.reader.word(`c001-000${n + 1}`, 0).click()
    await expect.poll(async () => (await marks(device)).findLast((m) => m.what === 'seeked' || m.what === 'playing')?.at ?? 0, SOON).toBeGreaterThan(at(n) - 1)
    const done = (await marks(device)).findLast((m) => Math.abs(m.at - at(n)) < 2)
    console.log('跳到', at(n), '秒，用了', Math.round((done?.time ?? 0) - before), '毫秒')
    expect((done?.time ?? 1e9) - before).toBeLessThan(2000)
  }
})
