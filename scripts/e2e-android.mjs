/**
 * pnpm e2e:android：在专用本地安卓模拟器上构建并安装隔离测试包 app.yuibook.reader.e2e，运行 tests/android/ 测试。
 * 严格隔离：
 * - 强制使用独立测试包 app.yuibook.reader.e2e（YuiBook-e2e.apk），禁止指向开发包 app.yuibook.reader
 * - 强制要求目标为本地专用模拟器 (emulator-XXXX)，绝不清理个人真机或开发包数据
 * 用法：
 *   YUIBOOK_TEST_ANDROID_SERIAL=emulator-5554 pnpm e2e:android
 *   加 --skip-build 跳过重新打包 APK；加 --business-only 只跑 UI 业务 E2E；加 --native-only 只跑原生集成
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const apkPath = join(root, 'apps/android/output/YuiBook-e2e.apk')
const pkg = 'app.yuibook.reader.e2e'
const skipBuild = process.argv.includes('--skip-build')
const businessOnly = process.argv.includes('--business-only')
const nativeOnly = process.argv.includes('--native-only')

function run(cmd, args, cwd = root, env = process.env) {
  const res = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

function detectEmulator() {
  const specified = process.env.YUIBOOK_TEST_ANDROID_SERIAL
  if (specified) {
    if (!/^emulator-\d+$/.test(specified)) {
      console.error(`拒绝非模拟器目标 ${specified}：安卓 E2E 仅允许在专用模拟器运行`)
      process.exit(1)
    }
    return specified
  }
  const out = execFileSync('adb', ['devices'], { encoding: 'utf8' })
  const match = out.match(/^(emulator-\d+)\s+device$/m)
  if (!match) {
    console.error('未检测到在线的安卓模拟器，请先启动专用模拟器或设置 YUIBOOK_TEST_ANDROID_SERIAL=emulator-XXXX')
    process.exit(1)
  }
  return match[1]
}

if (!skipBuild || !existsSync(apkPath)) {
  run('pnpm', ['apk', '--e2e'], root)
}

const serial = detectEmulator()
console.log(`使用专用模拟器：${serial}，隔离测试包：${pkg}`)
run('adb', ['-s', serial, 'install', '-r', '-t', apkPath], root)
const dump = execFileSync('adb', ['-s', serial, 'shell', 'dumpsys', 'package', pkg], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
if (!dump.includes('DEBUGGABLE')) {
  console.error(`安装校验失败：${pkg} 不是可调试的 E2E 包`)
  process.exit(1)
}
try {
  execFileSync('adb', ['-s', serial, 'shell', 'pm', 'grant', pkg, 'android.permission.POST_NOTIFICATIONS'], { stdio: 'ignore' })
} catch {
  // ignore
}

const env = { ...process.env, YUIBOOK_TEST_ANDROID_SERIAL: serial }
const businessSuites = ['tests/android/reader-playback.e2e.mjs', 'tests/android/mobile-ui.e2e.mjs', 'tests/android/business-flows.e2e.mjs']
const nativeSuites = ['tests/android/ui-native-bridge.e2e.mjs', 'tests/android/media-and-notify.e2e.mjs', 'tests/android/background-services.e2e.mjs']
const allSuites = readdirSync(join(root, 'tests/android'))
  .filter((name) => name.endsWith('.e2e.mjs'))
  .map((name) => `tests/android/${name}`)
const suites = businessOnly ? businessSuites : nativeOnly ? nativeSuites : allSuites

for (const file of suites) {
  console.log(`\n▶ 运行 ${file}`)
  run('node', [file], root, env)
}
console.log(`\n✓ 全部 ${suites.length} 组安卓 E2E 套件通过（目标：${serial} / ${pkg}）`)
