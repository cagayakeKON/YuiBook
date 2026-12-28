/**
 * 做一套升级演练用的安装包：现做一张只在这里用的证书，签好两个版本，更新说明指向测试里的地址。
 *   pnpm desktop:rehearse                      做 0.1.0 和 0.2.0
 *   pnpm desktop:rehearse --from=1.0.0 --to=1.0.1
 * 证书和密码放在 apps/desktop/output/rehearsal，不装进 Windows 的证书库，也不进仓库。应用只认这一张的指纹，正式版不认。
 */
import { execFileSync } from 'node:child_process'
import { randomBytes, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build, desktop, readOptions } from './desktop.mjs'
import { pack } from './desktop-package.mjs'

export const FEED = 'https://updates.yui.test/windows-update.json'
const home = join(desktop, 'output/rehearsal')

function openssl() {
  const git = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git')
  return [join(git, 'mingw64/bin/openssl.exe'), join(git, 'usr/bin/openssl.exe')].find((path) => existsSync(path)) ?? 'openssl'
}
/** 只够签代码的一张自签证书，三天后过期 */
function certificate() {
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  const at = (name) => join(home, name)
  const password = randomBytes(18).toString('hex')
  const run = (...args) => execFileSync(openssl(), args, { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } })
  run('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3', '-subj', '/CN=YuiBook rehearsal only', '-addext', 'extendedKeyUsage=codeSigning', '-addext', 'keyUsage=digitalSignature', '-keyout', at('key.pem'), '-out', at('cert.pem'))
  // 旧的加密方式，signtool 才读得懂
  run('pkcs12', '-export', '-keypbe', 'PBE-SHA1-3DES', '-certpbe', 'PBE-SHA1-3DES', '-macalg', 'sha1', '-inkey', at('key.pem'), '-in', at('cert.pem'), '-passout', `pass:${password}`, '-out', at('sign.pfx'))
  rmSync(at('key.pem'))
  writeFileSync(at('sign.txt'), password)
  return { pfx: at('sign.pfx'), password, thumbprint: new X509Certificate(readFileSync(at('cert.pem'))).fingerprint.replaceAll(':', '') }
}

const argv = process.argv.slice(2)
const value = (name, other) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? other
const { pfx, password, thumbprint } = certificate()
Object.assign(process.env, { YUIBOOK_WINDOWS_PFX: pfx, YUIBOOK_WINDOWS_PFX_PASSWORD: password })
const made = []
for (const version of [value('from', '0.1.0'), value('to', '0.2.0')]) {
  const options = { ...readOptions([]), channel: 'test', version, feed: FEED, thumbprint, publisher: '', server: '', notes: { 'zh-Hans': `演练用的 ${version}`, en: `Rehearsal build ${version}` } }
  await build(options)
  // 安装版不会加载命令行的 -r。只在演练包里带上相同的启动握手，正常启动和升级自启都不等待。
  const dist = join(desktop, 'dist')
  const main = join(dist, 'main.mjs')
  const loader = readFileSync(new URL('../tests/windows/loader.cjs', import.meta.url), 'utf8')
  writeFileSync(join(dist, 'rehearsal.cjs'), "if (process.argv.includes('--yuibook-playwright')) {\n" + loader + '\n}\n')
  writeFileSync(main, "import './rehearsal.cjs'\n" + readFileSync(main, 'utf8'))
  made.push(await pack(options))
}
writeFileSync(join(home, 'rehearsal.json'), `${JSON.stringify({ feed: FEED, thumbprint, versions: made }, null, 2)}\n`)
