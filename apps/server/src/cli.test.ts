import { expect, test, vi } from 'vitest'
import { Refused } from './auth/accounts.ts'

const close = vi.fn()
vi.mock('./db/index.ts', () => ({ openDb: () => ({ close }) }))
vi.mock('./app.ts', () => ({
  createApp: async () => ({
    accounts: {
      resetLink() {
        throw new Refused('broken')
      },
    },
  }),
}))

test('重设密码命令不把服务故障说成账号不存在，出错也关闭数据库', async ({ onTestFinished }) => {
  const { argv, exitCode } = process
  onTestFinished(() => {
    process.argv = argv
    process.exitCode = exitCode
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  vi.stubEnv('YUIBOOK_DATA', '.')
  vi.stubEnv('YUIBOOK_URL', 'https://yui.test')
  vi.stubEnv('YUIBOOK_SECRET', 's'.repeat(40))
  process.argv = ['node', 'cli', 'reset', 'yui@example.com']
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(import('./cli.ts')).rejects.toThrow('broken')
  expect(log).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})
