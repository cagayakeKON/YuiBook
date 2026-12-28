import type { Page } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { signIn, use } from '../e2e/servers/world.ts'
import { SYNC } from '../fakes/hosts.ts'
import { GOOD } from '../fakes/services.ts'
import { type Device, expect, people, SOON, test, text } from './world.ts'

/** 假装剪贴板里有这些字，登记的快捷键由测试来按。真的剪贴板和真的快捷键都不碰 */
const pretend = ({ electron }: Device, words: string, free = true, picture = false) =>
  electron.evaluate(
    ({ clipboard, globalShortcut, nativeImage }, { words, free, picture }) => {
      const here = globalThis as unknown as { press: () => void; reads: number; keys: string[] }
      here.reads = 0
      here.keys = []
      Object.assign(clipboard, {
        readText: async () => {
          here.reads++
          return words
        },
        has: async (type: string) => picture && type === 'image/png',
        read: async () => [{ types: ['image/png'], getType: async () => new Blob([new Uint8Array(nativeImage.createFromBitmap(Buffer.alloc(40 * 20 * 4, 200), { width: 40, height: 20 }).toPNG())]) }],
      })
      Object.assign(globalShortcut, {
        register(keys: string, run: () => void) {
          here.press = run
          if (free) here.keys = [keys]
          return free
        },
        unregister: (keys: string) => {
          here.keys = here.keys.filter((k) => k !== keys)
        },
        unregisterAll: () => {
          here.keys = []
        },
        isRegistered: (keys: string) => here.keys.includes(keys),
      })
    },
    { words, free, picture },
  )
const state = ({ electron }: Device) => electron.evaluate(() => (({ reads, keys }) => ({ reads, keys }))(globalThis as unknown as { reads: number; keys: string[] }))
async function press(device: Device): Promise<Page> {
  const opening = device.electron.waitForEvent('window')
  await device.electron.evaluate(() => (globalThis as unknown as { press(): void }).press())
  const page = await opening
  await expect(page.getByTestId(ids.panel.quickInput)).toBeVisible(SOON)
  return page
}
const spokenNow = (page: Page) => page.evaluate(() => document.querySelector('[data-testid="reader-sentence"][data-on]')?.getAttribute('data-id') ?? null)

test('迷你播放器和托盘管的是同一个播放器：停住不动、连着按不乱，译文、速度、停顿都跟着，关掉不影响播放', async ({ open, services }) => {
  const device = await open()
  const { app, electron, page } = device
  const reader = await app.openBook('yume')
  await reader.toggleSound()
  const menu = (id: string) =>
    electron.evaluate(
      ({ Menu }, id) =>
        Menu.getApplicationMenu()
          ?.items.flatMap((m) => m.submenu?.items ?? [])
          .find((m) => m.id === id)
          ?.click(),
      id,
    )
  const opening = electron.waitForEvent('window')
  await page.evaluate(() => (window as unknown as { yuibookDesktop: { mini(input: unknown): Promise<void> } }).yuibookDesktop.mini({ open: true }))
  const mini = await opening
  const at = (id: string) => mini.getByTestId(id)
  await expect(at(ids.panel.miniSentence)).toBeVisible(SOON)
  const box = () =>
    electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.isAlwaysOnTop())
        ?.getBounds(),
    )
  const placed = await box()
  await mini.waitForTimeout(1500)
  // 缩放不是整倍数的屏幕上，窗口以前会一直变大
  expect(await box()).toEqual(placed)
  await at(ids.panel.miniTranslate).click()
  await expect(at(ids.panel.miniTranslation)).toBeVisible()
  await at(ids.panel.miniToggle).click()
  await expect(at(ids.panel.mini)).toHaveAttribute('data-state', 'paused')
  await at(ids.panel.miniNext).click()
  const from = await spokenNow(page)
  await Promise.all([at(ids.panel.miniNext).click(), menu('next'), menu('next')])
  await expect.poll(() => spokenNow(page)).not.toBe(from)
  const order = (id: string | null) => Number(id?.slice(-4))
  await expect.poll(async () => order(await spokenNow(page)) - order(from)).toBe(3)
  // 小窗写的就是主窗口正在念的那一句，注音不算
  await expect(at(ids.panel.miniSentence)).toHaveText(
    await page.evaluate(() => {
      const one = document.querySelector('[data-testid="reader-sentence"][data-on]')?.cloneNode(true) as HTMLElement
      for (const ruby of one.querySelectorAll('rt, rp')) ruby.remove()
      return one.textContent ?? ''
    }),
  )
  await at(ids.panel.miniRate).click()
  await expect(at(ids.panel.miniRate)).toContainText('1.25')
  await at(ids.panel.miniGap).click()
  await expect(at(ids.panel.miniGap)).toHaveAttribute('aria-pressed', 'true')
  await at(ids.panel.miniClose).click()
  await expect.poll(() => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect(services.chats).toHaveLength(0)
  expect(services.count.said).toBe(0)
})

test('快捷查询：开了才登记，按下才读剪贴板；先看，点“查询”才发；收藏和历史在应用里都有，Esc 关掉', async ({ open, services }) => {
  const device = await open()
  const { app } = device
  await app.connect('openrouter', GOOD.openrouter)
  await pretend(device, '下人は雨の下でぼんやり考えていた。')
  await app.settings.go('look')
  expect(await state(device)).toEqual({ reads: 0, keys: [] })
  await app.get(ids.windows.quick).click()
  await expect.poll(async () => (await state(device)).keys).toHaveLength(1)
  expect((await state(device)).reads).toBe(0)
  await app.settings.dismiss()

  const quick = await press(device)
  await expect(quick.getByTestId(ids.panel.quickInput)).toHaveValue('下人は雨の下でぼんやり考えていた。')
  expect((await state(device)).reads).toBe(1)
  await quick.waitForTimeout(800)
  expect(services.chats).toHaveLength(0)
  await quick.getByTestId(ids.panel.quickSubmit).click()
  await expect(quick.getByTestId(ids.panel.quickTitle)).toBeVisible(SOON)
  expect(services.chats).toHaveLength(1)
  await quick.getByTestId(ids.panel.quickFavorite).click()
  await expect(quick.getByTestId(ids.panel.quickFavorite)).toHaveAttribute('aria-pressed', 'true')
  const closing = quick.waitForEvent('close')
  // 按下去窗口就没了，Playwright 等不到按键的回音
  await quick.keyboard.press('Escape').catch(() => undefined)
  await closing
  await app.start('/favorites')
  await app.favorites.kind('sentence').click()
  await expect(app.favorites.root).toContainText('下人は雨の下でぼんやり考えていた。')
  await app.start('/')
  expect(services.chats).toHaveLength(1)

  // 关了就不再登记
  await app.settings.go('look')
  await app.get(ids.windows.quick).click()
  await expect.poll(async () => (await state(device)).keys).toEqual([])
})

test('快捷键被别的程序占了：说清楚，不当作开着', async ({ open }) => {
  const device = await open({ offline: true })
  const { app } = device
  await pretend(device, '', false)
  await app.settings.go('look')
  await app.get(ids.windows.quick).click()
  await expect(app.get(ids.windows.panel)).toContainText(text('settings', 'windows.keysTaken'))
  expect((await state(device)).keys).toEqual([])
})

const enable = async ({ app }: Device) => {
  await app.settings.go('look')
  await app.get(ids.windows.quick).click()
  await app.settings.dismiss()
}
test('剪贴板里是图片：先看，移除以后一个字都不发；换了账号，窗口和草稿马上没有了', async ({ open, net, services }) => {
  await people(net)
  const device = await open()
  const { app, electron } = device
  await app.connect('openrouter', GOOD.openrouter)
  await pretend(device, '', true, true)
  await enable(device)
  const opening = electron.waitForEvent('window')
  await electron.evaluate(() => (globalThis as unknown as { press(): void }).press())
  const quick = await opening
  await expect(quick.getByTestId(ids.panel.quickImage)).toBeVisible(SOON)
  expect(await quick.getByTestId(ids.panel.quickImage).evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([40, 20])
  await quick.getByTestId(ids.panel.quickRemove).click()
  await expect(quick.getByTestId(ids.panel.quickImage)).toHaveCount(0)
  await expect(quick.getByTestId(ids.panel.quickInput)).toHaveValue('')
  await expect(quick.getByTestId(ids.panel.quickSubmit)).toBeDisabled()
  expect(services.chats).toHaveLength(0)

  await quick.getByTestId(ids.panel.quickInput).fill('まだ送っていない')
  const closing = quick.waitForEvent('close')
  await use(app, SYNC)
  await expect(app.server.dialog).toBeHidden(SOON)
  await signIn(app, SYNC)
  await closing
  await pretend(device, '新しい人')
  await app.settings.dismiss()
  await app.page.evaluate(() => (window as unknown as { yuibookDesktop: { settingsWrite(v: unknown): Promise<unknown> } }).yuibookDesktop.settingsWrite({ quickLookup: { on: true, keys: 'Ctrl+Alt+K' } }))
  const next = await press(device)
  await expect(next.getByTestId(ids.panel.quickInput)).toHaveValue('新しい人')
  expect(services.chats).toHaveLength(0)
})

test('真的向 Windows 登记：另一个程序占着时说占了，对方关掉才登记得上，退出以后放开', { tag: '@alone' }, async ({ open }) => {
  const keys = 'Ctrl+Alt+Shift+F11'
  const write = ({ page }: Device, on: boolean) => page.evaluate((v) => (window as unknown as { yuibookDesktop: { settingsWrite(v: unknown): Promise<{ quickLookup: { problem: string } }> } }).yuibookDesktop.settingsWrite({ quickLookup: v }), { on, keys })
  const [one, two] = [await open({ offline: true }), await open({ offline: true })]
  expect((await write(one, true)).quickLookup.problem).toBe('')
  expect((await write(two, true)).quickLookup.problem).toBe('taken')
  await write(one, false)
  expect((await write(two, true)).quickLookup.problem).toBe('')
  await two.kill()
  expect((await write(one, true)).quickLookup.problem).toBe('')
})
