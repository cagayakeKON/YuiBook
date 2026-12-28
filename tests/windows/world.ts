import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, test as base, type ElectronApplication, expect, type Page } from '@playwright/test'
import { App } from '../e2e/pages/app.ts'
import { accounts, isolated } from '../e2e/servers/world.ts'
import { withoutTestId } from '../e2e/test.ts'
import { BOOKS } from '../fakes/hosts.ts'
import { Net } from '../fakes/net.ts'
import { FakeServices } from '../fakes/services.ts'
import { fakeSound } from '../fakes/sound.ts'

export { text } from '../e2e/pages/base.ts'
export { expect }
export const SOON = { timeout: 30_000 }
/** 桌面版自己的来源。服务器要写明信任它才能登录 */
export const HOME = 'https://localhost'
const folder = fileURLToPath(new URL('../../apps/desktop', import.meta.url))
const program = join(folder, 'node_modules/electron/dist/electron.exe')

/** Electron 里没有 baseURL，自己补上 */
class WindowsApp extends App {
  override start(path = '/') {
    return super.start(new URL(path, HOME).href)
  }
}
export interface Device {
  electron: ElectronApplication
  app: App
  page: Page
  /** 资料文件夹。重开时沿用同一个 */
  data: string
  /** 再启动一次同一个应用，和双击文件、点跳转列表一样。它把东西交给开着的那一个就结束 */
  again(...args: string[]): Promise<void>
  /** 和用户退出一样：先保存再走 */
  quit(): Promise<void>
  /** 和断电、在任务管理器里结束一样：什么都来不及做 */
  kill(): Promise<void>
  /** 只结束后台进程，返回它的编号 */
  killWorker(): Promise<number>
  worker(): Promise<number>
}
export interface Launch {
  data?: string
  args?: string[]
  /** 不用假的播放器，测真的音频 */
  sound?: 'real'
  offline?: boolean
  /** 打开安装好的那一个，不是仓库里打包的。资料在它自己的文件夹里，不另外指定 */
  installed?: { program: string; env: Record<string, string> }
}
interface World {
  net: Net
  services: FakeServices
  open(options?: Launch): Promise<Device>
}
export const test = base.extend<Omit<World, 'net'>, { net: Net }>({
  net: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright 要这样写
    async ({}, use) => {
      const net = await Net.open([HOME])
      await use(net)
      await net.close()
    },
    { scope: 'worker', timeout: 90_000 },
  ],
  services: async ({ net }, use) => {
    const services = new FakeServices()
    net.reset()
    net.ai = services
    await use(services)
  },
  open: async ({ net, services }, use, info) => {
    net.ai = services
    const devices = new Set<Device>()
    const folders = new Set<string>()
    const errors: string[] = []
    await use(async ({ data: kept, args = [], sound, offline, installed } = {}) => {
      const data = kept ?? (installed ? '' : mkdtempSync(join(tmpdir(), 'yuibook-windows-')))
      if (!installed) folders.add(data)
      const own = installed ? ['--yuibook-playwright'] : ['-r', join(import.meta.dirname, 'loader.cjs'), folder, `--user-data-dir=${data}`]
      const app = await _electron.launch({
        executablePath: installed?.program ?? program,
        ...(installed && { env: { ...(process.env as Record<string, string>), ...installed.env } }),
        args: [...own, `--proxy-server=${offline ? 'http://127.0.0.1:9' : net.proxy}`, `--ignore-certificate-errors-spki-list=${net.trust}`, '--lang=zh-CN', ...args],
        timeout: 60_000,
      })
      if (sound !== 'real') await app.context().addInitScript(fakeSound)
      // Playwright 在 Windows 上隔着一个启动用的进程，要停的是应用自己的主进程
      const main = await app.evaluate(() => process.pid)
      const page = await app.firstWindow()
      page.on('pageerror', (e) => errors.push(e.message))
      const worker = () => app.evaluate(({ app }) => app.getAppMetrics().find((m) => m.serviceName === 'YuiBook Worker' || m.name === 'YuiBook Worker')?.pid ?? 0)
      const device: Device = {
        worker,
        async killWorker() {
          const pid = await worker()
          if (!pid) throw new Error('没有后台进程')
          process.kill(pid, 'SIGKILL')
          return pid
        },
        electron: app,
        app: new WindowsApp(page),
        page,
        data,
        async again(...more) {
          const other = spawn(installed?.program ?? program, [...own.slice(2), ...more], { stdio: 'ignore', env: { ...process.env, ...installed?.env } })
          await new Promise((done) => other.once('exit', done))
        },
        async quit() {
          devices.delete(device)
          await app.close()
        },
        async kill() {
          // 应用自己已经退出的，不用再停
          if (!devices.delete(device)) return
          const gone = app.waitForEvent('close')
          process.kill(main, 'SIGKILL')
          await gone
        },
      }
      devices.add(device)
      app.once('close', () => devices.delete(device))
      await expect(device.app.shelf.root.or(device.app.reader.root).or(device.app.settings.page).or(device.app.favorites.root).or(device.app.lookup.root).first()).toBeVisible(SOON)
      return device
    })
    for (const device of [...devices]) {
      if (info.status !== info.expectedStatus) await device.page.screenshot({ path: info.outputPath(`${[...devices].indexOf(device)}.png`) }).catch(() => undefined)
      else if (!device.page.isClosed()) expect(await withoutTestId(device.page), '能点的东西都要有 testid').toEqual([])
      await device.kill()
    }
    for (const data of folders) await tidy(data)
    expect(net.refused, '不能连测试代理以外的地址').toEqual([])
    expect(errors, '页面里不能有报错').toEqual([])
    isolated(net)
  },
})
/** 主进程没了以后，别的进程要过一会儿才放开文件 */
async function tidy(data: string) {
  for (let left = 40; ; left--) {
    try {
      return rmSync(data, { recursive: true, force: true })
    } catch (error) {
      if (!left) throw error
      await new Promise((done) => setTimeout(done, 250))
    }
  }
}
/** 两台服务器上各有一个账号，编号和邮箱都一样 */
export const people = async (net: Net) => {
  await accounts(net)
}
export { BOOKS }
