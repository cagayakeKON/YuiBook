import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ids } from '@yuibook/web/src/testids.ts'
import { expect, SOON, test } from './world.ts'

for (const mini of [false, true])
  test(`在别的程序里按快捷键查，Esc 以后焦点回到那个程序，不是 YuiBook 的${mini ? '迷你播放器' : '主窗口'}`, { tag: '@alone' }, async ({ open }) => {
    const { electron, page } = await open({ offline: true })
    const main = await electron.evaluate(() => process.pid)
    await electron.evaluate(({ clipboard, globalShortcut }) => {
      Object.assign(clipboard, { readText: async () => '雨', has: async () => false })
      Object.assign(globalShortcut, { register: (_: string, run: () => void) => Object.assign(globalThis, { press: run }) && true, isRegistered: () => true, unregister: () => undefined, unregisterAll: () => undefined })
    })
    await page.evaluate(() => (window as unknown as { yuibookDesktop: { settingsWrite(v: unknown): Promise<unknown> } }).yuibookDesktop.settingsWrite({ quickLookup: { on: true, keys: 'Ctrl+Alt+K' } }))
    if (mini) {
      const opening = electron.waitForEvent('window')
      await page.evaluate(() => (window as unknown as { yuibookDesktop: { mini(v: unknown): Promise<void> } }).yuibookDesktop.mini({ open: true }))
      await expect((await opening).getByTestId(ids.panel.mini)).toBeVisible(SOON)
    }
    const other = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('../files/front.ps1', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] })
    let front = 0
    const seen: number[] = []
    other.stdout.on('data', (data: Buffer) => {
      front = Number(data.toString().trim().split(/\s+/).at(-1))
      if (seen.at(-1) !== front) seen.push(front)
    })
    try {
      // 用户正在用别的程序时，系统不让测试窗口到前面来。那时测不了，不算失败也不算通过
      const ready = await expect
        .poll(() => front, { timeout: 15_000 })
        .toBe(other.pid)
        .then(
          () => true,
          () => false,
        )
      test.skip(!ready, '测试窗口没能到前面')
      const opening = electron.waitForEvent('window')
      await electron.evaluate(() => (globalThis as unknown as { press(): void }).press())
      const quick = await opening
      await expect(quick.getByTestId(ids.panel.quickInput)).toBeVisible(SOON)
      await expect.poll(() => front, SOON).toBe(main)
      const closing = quick.waitForEvent('close')
      await quick.keyboard.press('Escape').catch(() => undefined)
      await closing
      await page.waitForTimeout(600)
      // 用户可能正好点了别的程序，所以比的是 YuiBook 到前面来以前的那一个
      expect(front).not.toBe(main)
      expect(front).toBe(seen[seen.lastIndexOf(main) - 1])
    } finally {
      other.kill()
    }
  })
