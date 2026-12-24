import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { serverEnv } from './serverEnv.ts'

const server = fileURLToPath(new URL('../../apps/server', import.meta.url))
/** 在服务器上运行命令，和真的管理员一样，拿到链接 */
export async function serverLink(...args: ['invite', '--admin'?] | ['reset', string]): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, ['src/cli.ts', ...args.filter((a) => a !== undefined)], { cwd: server, env: { ...process.env, ...serverEnv } })
  return /https?:\/\/\S+/.exec(stdout)?.[0] ?? ''
}
/** 不重复的邮箱 */
export const someone = (name = 'yui'): string => `${name}.${Math.random().toString(36).slice(2, 10)}@example.com`
