import type { Page } from '@playwright/test'
import { narrate, waveOf, wavOf } from '../../../apps/web/src/testing/narrate.ts'
import { BOOKS, SYNC } from '../../fakes/hosts.ts'
import { file } from '../../files/rain.ts'
import { expect, SOON, signIn, synced, test, use } from './world.ts'

test('在 B 上，设备、录音、断网时的阅读都和平时一样；缓存里没有接口和别处的内容', async ({ app, another, net, browserName }) => {
  await use(app, SYNC)
  await expect(app.server.dialog).toBeHidden(SOON)
  await app.settings.dismiss()
  await signIn(app, SYNC)
  await expect(app.account.devices).toHaveCount(1)
  await app.settings.dismiss()
  await app.openImport.click()
  await app.importing.file.setInputFiles(file())
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  // 十分钟真的能放的声音，大到要另外下载
  const { words } = narrate(Array.from({ length: 60 }, () => 'ある日の暮方の事である。'))
  await app.reader.openSound()
  await app.reader.sound.upload.click()
  await app.recording.sound.setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: Buffer.from(await wavOf(waveOf(words, 600)).arrayBuffer()) })
  await app.recording.submit.click()
  await expect(app.recording.dialog).toBeHidden()
  await app.start()

  const other = await another('real')
  await use(other, SYNC)
  await expect(other.server.dialog).toBeHidden(SOON)
  await other.settings.dismiss()
  await signIn(other, SYNC)
  await expect(other.account.devices).toHaveCount(2)
  await other.settings.dismiss()
  await expect(other.shelf.cloudBadge(id)).toHaveAttribute('data-state', 'away', SOON)

  // 电脑上的 WebKit 放不了要登录的别处的声音，连请求都不发，真的 Safari 要在设备上试
  if (browserName === 'chromium') {
    await watchPlayers(other.page)
    await other.reopen()
    const reader = await other.openBook(id)
    await reader.toggleSound()
    await expect.poll(() => playing(other.page), SOON).toMatchObject({ from: SYNC, moving: true })
    await other.page.evaluate(() => {
      const [player] = (window as unknown as { players: HTMLAudioElement[] }).players.filter((p) => p.src.startsWith('http'))
      if (player) player.currentTime = 540
    })
    await expect.poll(() => playing(other.page), SOON).toMatchObject({ late: true, moving: true })
    const heard = net.to(SYNC, '/api/files/listen/')
    expect(heard.every((s) => s.status === 206 && s.headers.range && s.headers.cookie)).toBe(true)
    expect(heard.some((s) => Number(/bytes=(\d+)/.exec(s.headers.range ?? '')?.[1]) > 4_000_000)).toBe(true)
    await reader.toggleSound()
  }
  // 下载下来，断网也能读
  await other.start()
  await other.shelf.menu(id, 'Download')
  await expect(other.shelf.cloudBadge(id)).toHaveCount(0, SOON)
  await synced(other)
  await other.settings.dismiss()
  net.cut(SYNC)
  await other.reopen()
  await other.openBook(id)
  await expect(other.reader.sentence('c002-0001')).toBeVisible()
  // 应用自己的文件都从原来的网站来，A 的接口一次也没有用
  expect(net.to(BOOKS).filter((s) => s.path !== '/api/server')).toEqual([])
  expect(net.to(SYNC).every((s) => s.path.startsWith('/api/'))).toBe(true)
  const cached = await other.page.evaluate(async () => {
    const names = await caches.keys()
    const all = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((r) => r.url)))
    return all.flat()
  })
  if (browserName === 'chromium') expect(cached.length).toBeGreaterThan(5)
  expect(cached.filter((url) => !url.startsWith(`${BOOKS}/`) || url.includes('/api/'))).toEqual([])
  // 选了哪一台只在这个浏览器里，不进同步的设置；浏览器里也没有存密码和登录
  const kept = await other.page.evaluate(() => JSON.stringify({ ...localStorage }))
  expect(kept).toContain(SYNC)
  expect(kept).not.toMatch(/password|token/i)
  expect(net.to(SYNC, '/api/sync/push').some((s) => s.body.includes('sync.yui.test'))).toBe(false)
})

/** 记下应用开的播放器，看它从哪里放、有没有真的往前走 */
const watchPlayers = (page: Page) =>
  page.addInitScript(() => {
    const players: HTMLAudioElement[] = []
    const Real = window.Audio
    function Audio(src?: string) {
      const made = src === undefined ? new Real() : new Real(src)
      players.push(made)
      return made
    }
    Object.assign(window, { players, Audio })
  })
const playing = (page: Page) =>
  page.evaluate(async () => {
    const player = (window as unknown as { players: HTMLAudioElement[] }).players.find((p) => p.src.startsWith('http'))
    if (!player) return null
    const before = player.currentTime
    await new Promise((done) => setTimeout(done, 400))
    return { from: new URL(player.src).origin, moving: player.currentTime > before, late: before >= 540 }
  })
