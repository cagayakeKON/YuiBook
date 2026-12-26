/**
 * pnpm apk：打包网页、同步到 Capacitor 安卓工程并构建 APK。
 * 默认构建 debug 包（app.yuibook.reader）；
 * 加 --e2e 构建独立隔离测试包（app.yuibook.reader.e2e，产物 apps/android/output/YuiBook-e2e.apk）；
 * 加 --release 构建 release 包（app.yuibook.reader）。
 * 可用 --server=https://... 在打包时指定默认同步服务器，或用 --no-build 跳过网页构建。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const androidApp = join(root, 'apps/android')
const androidProject = join(androidApp, 'android')
const outputDir = join(androidApp, 'output')

const args = new Set(process.argv.slice(2))
const release = args.has('--release')
const e2e = !release && args.has('--e2e')
const skipWebBuild = args.has('--no-build')
const serverArg = process.argv.slice(2).find((a) => a.startsWith('--server='))
const defaultServer = serverArg ? serverArg.slice('--server='.length) : process.env.VITE_YUIBOOK_SERVER

function run(command, commandArgs, cwd, env = process.env) {
  const result = spawnSync(command, commandArgs, {
    cwd,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const buildEnv = {
  ...process.env,
  YUIBOOK_APK_DEBUG: release ? '0' : '1',
  ...(defaultServer ? { VITE_YUIBOOK_SERVER: defaultServer } : {}),
}

if (!skipWebBuild) {
  console.log('1/3 构建网页产物与词典…')
  run('pnpm', ['build'], root, buildEnv)
} else {
  console.log('1/3 跳过网页构建（--no-build）')
}

console.log('2/3 同步产物到 Capacitor 安卓工程…')
run('pnpm', ['--filter', '@yuibook/android', 'exec', 'cap', 'sync', 'android'], root, buildEnv)

const variant = release ? 'release' : e2e ? 'e2e' : 'debug'
console.log(`3/3 使用 Gradle 构建 ${variant} APK…`)
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'
const task = release ? 'assembleRelease' : e2e ? 'assembleE2e' : 'assembleDebug'
run(gradlew, ['--no-daemon', '--max-workers=2', task], androidProject, buildEnv)

const apkDir = join(androidProject, 'app/build/outputs/apk', variant)
const builtApk = join(apkDir, release ? 'app-release-unsigned.apk' : e2e ? 'app-e2e.apk' : 'app-debug.apk')
const signedReleaseApk = join(apkDir, 'app-release.apk')
const sourceApk = existsSync(signedReleaseApk) && release ? signedReleaseApk : builtApk

if (!existsSync(sourceApk)) {
  console.error(`未找到构建产物：${sourceApk}`)
  process.exit(1)
}

mkdirSync(outputDir, { recursive: true })
const targetName = release ? 'YuiBook-release.apk' : e2e ? 'YuiBook-e2e.apk' : 'YuiBook-debug.apk'
const targetApk = join(outputDir, targetName)
copyFileSync(sourceApk, targetApk)
console.log(`\n✓ APK 已生成：${targetApk}`)
