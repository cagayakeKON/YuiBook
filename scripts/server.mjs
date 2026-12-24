/**
 * pnpm server：在自己的电脑上开同步服务。真的服务器用环境变量，不用这个文件。
 *   pnpm server                  开着，改了代码自动重启
 *   pnpm server invite --admin   建管理员的链接，第一个账号用它
 *   pnpm server invite           邀请一个人
 *   pnpm server reset 邮箱       重设密码的链接
 * 账号和数据在 apps/server/.data。把自己的书放进账号以后不要删：账号没了，退出以后就打不开那一套书。
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const server = fileURLToPath(new URL('../apps/server', import.meta.url))
const data = join(server, '.data')

/** 自己电脑上用的配置。签名的密钥第一次用时随机做一个，存在 .data 里 */
export function localEnv() {
  mkdirSync(data, { recursive: true })
  const file = join(data, 'secret')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 })
  return { YUIBOOK_URL: 'http://localhost:5180', YUIBOOK_SECRET: readFileSync(file, 'utf8'), YUIBOOK_DATA: data, YUIBOOK_PORT: '5182', ...process.env }
}
export const startServer = () => spawn(process.execPath, ['--watch', '--watch-preserve-output', 'src/main.ts'], { cwd: server, env: localEnv(), stdio: 'inherit' })

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const run = args.length ? spawn(process.execPath, ['src/cli.ts', ...args], { cwd: server, env: localEnv(), stdio: 'inherit' }) : startServer()
  run.on('exit', (code) => process.exit(code ?? 0))
}
