/**
 * 在服务器上运行的命令：
 *   pnpm server invite --admin   建管理员的链接，第一个账号用它
 *   pnpm server invite           邀请一个人
 *   pnpm server reset 邮箱       重设密码的链接，管理员自己忘了密码时用
 */
import { mkdirSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from './app.ts'
import { Refused } from './auth/accounts.ts'
import { readConfig } from './config.ts'
import { openDb } from './db/index.ts'
import { prepareRestoredCopy } from './db/restore.ts'

const [command, ...rest] = process.argv.slice(2)
const config = readConfig(process.env)
mkdirSync(config.data, { recursive: true })
const show = (what: string, { url, expiresAt }: { url: string; expiresAt: number }) => console.log(`${what}（仅可使用一次，有效期至 ${new Date(expiresAt).toLocaleString('zh-CN')}）：\n${url}`)

const db = openDb(join(config.data, 'yuibook.db'))
try {
  const { accounts } = await createApp(db, config, undefined, false)
  if (command === 'storage') {
    const disk = statfsSync(config.data)
    const bytes = (suffix: string) => statSync(join(config.data, 'yuibook.db' + suffix), { throwIfNoEntry: false })?.size ?? 0
    const files = db.prepare('SELECT coalesce(sum(packed),0) AS total, coalesce(sum(packed) FILTER (WHERE free_since IS NOT NULL),0) AS unlinked FROM parts').get()
    const undo = db.prepare('SELECT count(*) AS batches, coalesce(sum(length(CAST(before AS BLOB))),0) AS bytes FROM app_changes').get()
    console.log(JSON.stringify({ unit: 'bytes', capacity: disk.blocks * disk.bsize, available: disk.bavail * disk.bsize, database: bytes(''), wal: bytes('-wal'), shm: bytes('-shm'), files, undo }))
  } else if (command === 'prepare-restored-copy' && rest[0] === '--invalidate-credentials') {
    prepareRestoredCopy(db)
    console.log('已更新同步状态并停用所有旧凭据。请核实管理员身份，并运行 reset <邮箱> 生成新的重设密码链接。')
  } else if (command === 'invite') show(rest.includes('--admin') ? '管理员注册链接' : '邀请链接', accounts.invite(rest.includes('--admin')))
  else if (command === 'reset' && rest[0]) show('重设密码链接', accounts.resetLink({ email: rest[0] }))
  else {
    console.error(
      [
        '用法：',
        '  invite [--admin]                                生成邀请链接（加 --admin 为管理员注册链接）',
        '  reset <邮箱>                                    为指定账号生成重设密码链接',
        '  storage                                         查看存储占用统计',
        '  prepare-restored-copy --invalidate-credentials  恢复备份后刷新同步状态并停用旧凭据',
      ].join('\n'),
    )
    process.exitCode = 1
  }
} catch (e) {
  if (command !== 'reset' || !(e instanceof Refused) || e.problem !== 'notFound') throw e
  console.error('未找到该邮箱对应的账号')
  process.exitCode = 1
} finally {
  db.close()
}
