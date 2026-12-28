/**
 * 把打包好的桌面版做成 NSIS 安装包，由 desktop.mjs package 调用。产物在 apps/desktop/output/<包>-<版本>：
 *   安装包、SHA256SUMS.txt、build.json（版本、签名、哈希、来自哪次提交），签过名的还有 windows-update.json。
 *
 * 签名：正式版只在受保护的 CI 里做。用 Azure 的签名服务（YUIBOOK_AZURE_SIGNING 写 端点|账户|证书配置，登录信息用 AZURE_*），
 * 或者证书文件（WIN_CSC_LINK 和 WIN_CSC_KEY_PASSWORD）。都没有就不做；
 * 测试版可以用演练时现做的证书（YUIBOOK_WINDOWS_PFX、YUIBOOK_WINDOWS_PFX_PASSWORD），没有就在文件名里写明 unsigned。
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { desktop, root } from './desktop.mjs'

/** 和 apps/desktop/src/main/profile.ts 一样。正式版的定下来就不能再改 */
export const APPS = {
  release: { name: 'YuiBook', id: 'app.yuibook.desktop', folder: 'yuibook', file: 'YuiBook-Setup' },
  test: { name: 'YuiBook Test', id: 'app.yuibook.desktop.test', folder: 'yuibook-test', file: 'YuiBook-Test-Setup' },
  dev: { name: 'YuiBook Dev', id: 'app.yuibook.desktop.dev', folder: 'yuibook-dev', file: 'YuiBook-Dev-Setup' },
}
const hashOf = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

export function signingFrom({ channel, publisher }, env = process.env) {
  if (channel === 'release') {
    if (!publisher) throw new Error('正式版要写明发布者：--publisher=')
    if (env.YUIBOOK_AZURE_SIGNING) {
      const [endpoint, codeSigningAccountName, certificateProfileName] = env.YUIBOOK_AZURE_SIGNING.split('|')
      if (!endpoint || !codeSigningAccountName || !certificateProfileName) throw new Error('YUIBOOK_AZURE_SIGNING 要写成 端点|账户|证书配置')
      return { azure: { publisherName: publisher, endpoint, codeSigningAccountName, certificateProfileName } }
    }
    if (!env.WIN_CSC_LINK) throw new Error('正式版要用正式的证书签名，证书只在受保护的 CI 里。本机请用 --channel=test')
    return { file: env.WIN_CSC_LINK, password: env.WIN_CSC_KEY_PASSWORD ?? '' }
  }
  return env.YUIBOOK_WINDOWS_PFX ? { file: env.YUIBOOK_WINDOWS_PFX, password: env.YUIBOOK_WINDOWS_PFX_PASSWORD ?? '' } : null
}
export function configOf({ channel, version }, signing, output) {
  const app = APPS[channel]
  return {
    appId: app.id,
    productName: app.name,
    copyright: 'YuiBook',
    extraMetadata: { name: app.folder, productName: app.name, version },
    directories: { output },
    // 桌面版没有运行时的依赖，全都打包进 dist 了
    files: ['dist/**/*', 'package.json', '!**/node_modules/**'],
    asar: true,
    npmRebuild: false,
    electronDist: join(desktop, 'node_modules/electron/dist'),
    electronLanguages: ['en-US', 'zh-CN', 'ja'],
    // 不能当成 Node 来用，不认环境变量里的参数，只运行核对过的那一份代码
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: channel !== 'release',
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
    },
    // NSIS 用它默认的那一套：新的 1.2.1 在 Windows 上经过一层 cmd，带引号的参数会断开
    toolsets: { winCodeSign: '1.1.0' },
    publish: null,
    forceCodeSigning: signing !== null,
    win: {
      target: [{ target: 'nsis', arch: ['x64'] }],
      icon: join(root, 'apps/web/public/icons/icon-512.png'),
      executableName: app.name,
      requestedExecutionLevel: 'asInvoker',
      verifyUpdateCodeSignature: false,
      ...(signing && (signing.azure ? { azureSignOptions: signing.azure } : { signtoolOptions: { certificateFile: signing.file, certificatePassword: signing.password, signingHashAlgorithms: ['sha256'] } })),
    },
    nsis: {
      oneClick: true,
      perMachine: false,
      allowElevation: false,
      createDesktopShortcut: false,
      createStartMenuShortcut: true,
      shortcutName: app.name,
      uninstallDisplayName: app.name,
      runAfterFinish: true,
      // 书库是用户自己的，卸载时留着
      deleteAppDataOnUninstall: false,
      differentialPackage: false,
      installerLanguages: ['en_US', 'zh_CN'],
      include: join(desktop, 'installer.nsh'),
      warningsAsErrors: true,
      artifactName: `${app.file}-\${version}${signing ? '' : '-unsigned'}.\${ext}`,
    },
  }
}
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

export async function pack(options) {
  const { channel, version } = options
  const signing = signingFrom(options)
  const output = join(desktop, 'output', `${channel}-${version}`)
  rmSync(output, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })
  // 正式版压到最小。测试版差几 MB 没有关系，快几倍
  if (channel !== 'release') process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL ??= '3'
  const { build, Platform, Arch } = createRequire(join(desktop, 'package.json'))('electron-builder')
  await build({ projectDir: desktop, targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), config: configOf(options, signing, output), publish: 'never' })
  for (const extra of ['builder-debug.yml', 'builder-effective-config.yaml']) rmSync(join(output, extra), { force: true })
  const installer = readdirSync(output).find((f) => f.endsWith('.exe'))
  if (!installer) throw new Error('没有做出安装包')
  const path = join(output, installer)
  const sha256 = hashOf(path)
  const { sizeBytes, app } = { sizeBytes: statSync(path).size, app: APPS[channel] }
  writeFileSync(join(output, 'SHA256SUMS.txt'), `${sha256}  ${installer}\n`)
  const electron = JSON.parse(readFileSync(join(desktop, 'node_modules/electron/package.json'), 'utf8')).version
  const about = {
    channel,
    appId: app.id,
    versionName: version,
    installer,
    sizeBytes,
    sha256,
    asarSha256: hashOf(join(output, 'win-unpacked/resources/app.asar')),
    signed: signing !== null,
    publisher: options.publisher,
    thumbprint: channel === 'release' ? '' : options.thumbprint,
    electron,
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
  }
  writeFileSync(join(output, 'build.json'), `${JSON.stringify(about, null, 2)}\n`)
  if (signing) writeFileSync(join(output, 'windows-update.json'), feedOf(about, options.notes))
  console.log(`安装包：${path}\n大小：${sizeBytes}\nSHA-256：${sha256}\n签名：${signing ? '有' : '没有，只能自己试用'}`)
  return about
}
/** 应用检查更新时读的那一份。没有签名的包不能放进去 */
export function feedOf(about, notes = {}) {
  if (!about.signed) throw new Error('没有签名的安装包不能用来更新')
  const { appId, versionName, installer, sizeBytes, sha256 } = about
  return `${JSON.stringify({ schemaVersion: 1, appId, versionName, installer, sizeBytes, sha256, notes }, null, 2)}\n`
}
