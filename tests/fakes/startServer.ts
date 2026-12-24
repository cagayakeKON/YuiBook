/** 测试用的同步服务：真的服务器，账号和数据放在临时文件夹，每次从头来 */
import { rmSync } from 'node:fs'
import { serverEnv } from './serverEnv.ts'

rmSync(serverEnv.YUIBOOK_DATA, { recursive: true, force: true })
Object.assign(process.env, serverEnv)
await import('../../apps/server/src/main.ts')
