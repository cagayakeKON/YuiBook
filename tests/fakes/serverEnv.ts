import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** 5180、5182 是平时开发用的，这里用别的端口，不碰那边的账号和数据 */
export const serverEnv = {
  YUIBOOK_URL: `http://localhost:${process.env.YUIBOOK_TEST_WEB_PORT ?? 5181}`,
  YUIBOOK_SECRET: 'only-for-tests-only-for-tests-only-for-tests',
  YUIBOOK_DATA: join(tmpdir(), 'yuibook-e2e-server'),
  YUIBOOK_PORT: process.env.YUIBOOK_TEST_API_PORT ?? '5183',
  // 每个测试说自己是从不同的地方来的，试密码的次数才不会算在一起
  YUIBOOK_BEHIND_PROXY: '1',
}
