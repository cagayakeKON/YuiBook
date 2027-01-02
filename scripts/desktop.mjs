/**
 * Windows 桌面版（apps/desktop）的几个命令：
 *   pnpm desktop:dev      打包开发版并打开，资料在 apps/desktop/.data/dev，和正式版、测试版分开
 *   pnpm desktop:build    只打包网页、主进程、后台进程和预加载，产物在 apps/desktop/dist
 *   pnpm desktop:test     单元测试，再用 Playwright 打开真的 Electron。先要打包好开发版
 *   pnpm desktop:rehearse 做两个用测试证书签好的版本，见 desktop-rehearse.mjs
 *   pnpm desktop:installed 真的运行上面那两个安装包：安装、升级、卸载。只在隔离的环境里肯运行
 *   pnpm desktop:package  打包并做成 NSIS 安装包，产物和哈希在 apps/desktop/output。不写 --channel 就是测试版
 *
 * 可用的选项：--channel=dev|test|release、--version-name=1.2.3、--server=https://...、--no-web（沿用上次的网页产物）、
 * --feed=更新说明的地址、--publisher=更新时认的发布者、--thumbprint=更新时认的证书指纹。正式版的指纹固定取自 apps/desktop/release.crt。
 */
import { spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const desktop = join(root, 'apps/desktop')
const CHANNELS = ['dev', 'test', 'release']
/** Windows 显示的那种证书指纹 */
export const thumbprintOf = (path) => new X509Certificate(readFileSync(path)).fingerprint.replaceAll(':', '')

export function readOptions(argv) {
  const value = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
  const channel = value('channel') ?? 'dev'
  const version = value('version-name') ?? process.env.YUIBOOK_VERSION_NAME ?? '0.0.0'
  if (!CHANNELS.includes(channel)) throw new Error(`没有这种包：${channel}`)
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version)) throw new Error(`版本号要写成 1.2.3：${version}`)
  const pick = (name, env) => value(name) ?? process.env[env] ?? ''
  const thumbprint = channel === 'release' ? thumbprintOf(join(desktop, 'release.crt')) : pick('thumbprint', 'YUIBOOK_DESKTOP_THUMBPRINT')
  return { channel, version, server: pick('server', 'VITE_YUIBOOK_SERVER'), feed: pick('feed', 'YUIBOOK_DESKTOP_FEED'), publisher: pick('publisher', 'YUIBOOK_DESKTOP_PUBLISHER'), thumbprint, web: !argv.includes('--no-web') }
}
/** shell 只给 pnpm 用，参数都是这个文件里写死的 */
export const run = (command, args, { cwd = root, env = {}, shell = false } = {}) =>
  new Promise((done, fail) => {
    const p = spawn(command, args, { cwd, stdio: 'inherit', shell, env: { ...process.env, ...env } })
    p.on('error', fail)
    p.on('close', (code) => (code === 0 ? done() : fail(new Error(`${args.find((a) => /\w/.test(a)) ?? command} 没有做成（${code}）`))))
  })
const node = (args, options) => run(process.execPath, args, options)
const vite = (cwd, args, env) => node([join(cwd, 'node_modules/vite/bin/vite.js'), 'build', ...args, '--logLevel', 'warn'], { cwd, env })

/** Electron 自己带的那个程序，不经过 cmd */
const electron = () => join(desktop, 'node_modules/electron/dist/electron.exe')

export async function build(options) {
  // 安装依赖时不会顺便下载 Electron。它核对过自带的哈希才解开
  if (!existsSync(electron())) await node([join(desktop, 'node_modules/electron/install.js')])
  await node([join(root, 'scripts/dict.mjs')])
  const env = { YUIBOOK_CHANNEL: options.channel, YUIBOOK_VERSION_NAME: options.version, YUIBOOK_DESKTOP_FEED: options.feed, YUIBOOK_DESKTOP_PUBLISHER: options.publisher, YUIBOOK_DESKTOP_THUMBPRINT: options.thumbprint, VITE_YUIBOOK_SERVER: options.server }
  const dist = join(desktop, 'dist')
  mkdirSync(dist, { recursive: true })
  if (options.web || !existsSync(join(dist, 'web/index.html'))) await vite(join(root, 'apps/web'), ['--mode', 'desktop', '--outDir', join(dist, 'web'), '--emptyOutDir'], env)
  for (const old of ['main.mjs', 'worker.mjs', 'preload', 'rehearsal.cjs']) rmSync(join(dist, old), { recursive: true, force: true })
  await Promise.all(['main', 'app', 'mini', 'quick'].map((mode) => vite(desktop, ['--mode', mode], env)))
  copyFileSync(join(root, 'apps/web/public/icons/icon-512.png'), join(dist, 'icon.png'))
}
/** 在 tests 文件夹里运行一套 Playwright，多写的参数原样交给它 */
const playwright = (config, argv) => node([join(root, 'tests/node_modules/@playwright/test/cli.js'), 'test', '--config', config, ...argv.filter((a) => a !== '--no-build' && !a.startsWith('--channel'))], { cwd: join(root, 'tests') })

async function main() {
  const [command, ...argv] = process.argv.slice(2)
  const options = readOptions(argv)
  if (command === 'build') return build(options)
  if (command === 'dev') {
    await build({ ...options, channel: 'dev' })
    const data = join(desktop, '.data/dev')
    mkdirSync(data, { recursive: true })
    return run(electron(), [desktop, `--user-data-dir=${data}`])
  }
  if (command === 'test') {
    if (!argv.includes('--no-build')) await build({ ...options, channel: 'dev' })
    await node([join(root, 'node_modules/vitest/vitest.mjs'), 'run', 'apps/desktop'])
    // 要用整个 Windows 的焦点和媒体控制的几条，等别的都关了再一条一条地跑。前面的没过也接着跑，两边的结果都看得到
    if (argv.some((a) => /^(?:-g|--grep)/.test(a))) return playwright('desktop.config.ts', argv)
    const rest = argv.filter((a) => !a.startsWith('--workers'))
    const first = await playwright('desktop.config.ts', [...argv, '--grep-invert=@alone', '--pass-with-no-tests']).then(
      () => null,
      (error) => error,
    )
    await playwright('desktop.config.ts', [...rest, '--grep=@alone', '--workers=1', '--output=test-results/windows-alone', '--pass-with-no-tests'])
    if (first) throw first
    return
  }
  if (command === 'installed') return playwright('installed.config.ts', argv)
  if (command === 'package') {
    const { pack, signingFrom } = await import('./desktop-package.mjs')
    const packing = argv.some((a) => a.startsWith('--channel=')) ? options : { ...options, channel: 'test' }
    // 缺证书的早一点说，不用等打包完
    signingFrom(packing)
    await build(packing)
    return pack(packing)
  }
  throw new Error('用法：node scripts/desktop.mjs dev|build|test|installed|package')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
