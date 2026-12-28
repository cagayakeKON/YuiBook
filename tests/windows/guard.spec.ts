import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EVIL, SYNC } from '../fakes/hosts.ts'
import { GOOD } from '../fakes/services.ts'
import { expect, test } from './world.ts'

test('网页跳不出去，开不了新窗口，嵌不了别的网页，也连不到名单以外的地址', async ({ open, net }) => {
  const { page, electron } = await open()
  const tried = await page.evaluate(
    async ([evil, sync]) => {
      const reach = (url: string, init?: RequestInit) =>
        fetch(url, init).then(
          (r) => r.status,
          () => 'refused',
        )
      const opened = window.open(evil, '_blank')
      const frame = Object.assign(document.createElement('iframe'), { src: `${evil}/frame` })
      document.body.append(frame)
      await new Promise((done) => setTimeout(done, 500))
      frame.remove()
      const ask = async (name: string) => (await navigator.permissions.query({ name: name as PermissionName })).state
      return {
        opened: opened === null,
        outside: await Promise.all([reach(evil as string), reach(`${evil}/api/server`), reach(`${sync}/api/sync/pull`), reach('http://127.0.0.1:9/'), reach('https://openrouter.ai/api/v1/credits'), reach('https://openrouter.ai/api/v1/models', { method: 'DELETE' })]),
        permissions: await Promise.all(['geolocation', 'notifications', 'microphone', 'camera'].map(ask)),
      }
    },
    [EVIL, SYNC],
  )
  expect(tried.opened).toBe(true)
  // 问一个地址是不是 YuiBook 可以，这台假的回答 200。别的都没有发出去
  expect(tried.outside).toEqual(['refused', 200, 'refused', 'refused', 'refused', 'refused'])
  expect(tried.permissions).toEqual(['denied', 'denied', 'denied', 'denied'])
  await page.evaluate((evil) => {
    location.href = evil
  }, EVIL)
  await page.waitForTimeout(500)
  expect(page.url()).toBe('https://localhost/')
  expect(await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect(net.seen.map((s) => `${s.to}${s.path}`)).toEqual([`${EVIL}/api/server`])
})

test('桥只有写明的那些名字，别人的存储、乱写的参数和小窗的页面都调不动', async ({ open }) => {
  const { page, electron } = await open()
  const said = await page.evaluate(async () => {
    type Any = Record<string, (input?: unknown) => Promise<unknown>>
    const bridge = (window as unknown as { yuibookDesktop: Any }).yuibookDesktop
    const why = (work?: Promise<unknown>) =>
      (work ?? Promise.resolve('none')).then(
        () => 'ok',
        (e: Error) => e.message,
      )
    return {
      raw: ['ipcRenderer', 'send', 'invoke', 'fetch', 'exec', 'openPath'].filter((name) => name in bridge),
      space: await why(bridge.keyTails?.({ space: 's9' })),
      extra: await why(bridge.keyTails?.({ space: '', path: 'C:\\Windows' })),
      path: await why(bridge.filesRead?.({ handle: 'C:\\Windows\\win.ini', offset: 0, length: 10 })),
      server: await why(bridge.sessionFind?.({ server: 'http://plain.example' })),
    }
  })
  expect(said.raw).toEqual([])
  expect(said.space).toBe('space.changed')
  expect(said.extra).toBe('desktop.input')
  expect(said.path).not.toBe('ok')
  expect(said.server).toBe('desktop.input')
  // 同一扇窗里换成小窗的那一页，也跳不过去
  await page.evaluate(() => {
    location.href = '/mini.html'
  })
  await page.waitForTimeout(300)
  expect(page.url()).toBe('https://localhost/')
  // 嵌进来的同源页面不算主框架，桥不理它
  const inside = await page.evaluate(async () => {
    const frame = Object.assign(document.createElement('iframe'), { src: '/icon.svg' })
    document.body.append(frame)
    await new Promise((done) => setTimeout(done, 500))
    const has = 'yuibookDesktop' in (frame.contentWindow ?? {})
    frame.remove()
    return has
  })
  expect(inside).toBe(false)
  expect(await electron.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox'))).toBe(false)
})

test('密钥只在主进程加密保存，网页只看得到末尾四位；断开以后文件里也没有', async ({ open, services }) => {
  const first = await open()
  await first.app.connect('openrouter', GOOD.openrouter)
  await first.app.connect('deepgram', GOOD.deepgram)
  expect(services.urls.length).toBeGreaterThan(1)
  const everything = await first.page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name ?? '')
    const rows: unknown[] = [{ ...localStorage }, { ...sessionStorage }]
    for (const name of names) {
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open(name)
        r.onsuccess = () => done(r.result)
        r.onerror = () => fail(r.error)
      })
      for (const store of db.objectStoreNames)
        rows.push(
          await new Promise((done) => {
            const r = db.transaction(store).objectStore(store).getAll()
            r.onsuccess = () => done(r.result)
          }),
        )
      db.close()
    }
    return JSON.stringify(rows)
  })
  for (const secret of Object.values(GOOD)) {
    expect(everything).not.toContain(secret)
    expect(readFileSync(join(first.data, 'secrets.bin')).toString('latin1')).not.toContain(secret)
  }
  await first.kill()

  const { app } = await open({ data: first.data })
  await app.settings.go('keys')
  await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'on')
  await expect(app.settings.key('openrouter').row).toContainText(GOOD.openrouter.slice(-4))
  await app.settings.key('openrouter').disconnect.click()
  await app.settings.keyConfirm.click()
  await expect(app.settings.key('openrouter').row).toHaveAttribute('data-state', 'none')
  await expect(app.settings.key('deepgram').row).toHaveAttribute('data-state', 'on')
})
