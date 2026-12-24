/**
 * 在服务器上运行的命令：
 *   pnpm server invite --admin   建管理员的链接，第一个账号用它
 *   pnpm server invite           邀请一个人
 *   pnpm server reset 邮箱       重设密码的链接，管理员自己忘了密码时用
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from './app.ts'
import { Refused } from './auth/accounts.ts'
import { readConfig } from './config.ts'
import { openDb } from './db/index.ts'

const [command, ...rest] = process.argv.slice(2)
const config = readConfig(process.env)
mkdirSync(config.data, { recursive: true })
const show = (what: string, { url, expiresAt }: { url: string; expiresAt: number }) => console.log(`${what}，只能用一次，${new Date(expiresAt).toLocaleString('zh-CN')} 以前有效：\n${url}`)

const db = openDb(join(config.data, 'yuibook.db'))
try {
  const { accounts } = await createApp(db, config)
  if (command === 'invite') show(rest.includes('--admin') ? '管理员的注册链接' : '邀请链接', accounts.invite(rest.includes('--admin')))
  else if (command === 'reset' && rest[0]) show('重设密码的链接', accounts.resetLink({ email: rest[0] }))
  else {
    console.error('用法：invite [--admin] 或 reset 邮箱')
    process.exitCode = 1
  }
} catch (e) {
  if (command !== 'reset' || !(e instanceof Refused) || e.problem !== 'notFound') throw e
  console.error('没有这个账号')
  process.exitCode = 1
} finally {
  db.close()
}
