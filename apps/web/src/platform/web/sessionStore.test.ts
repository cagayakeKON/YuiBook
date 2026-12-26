import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { sessionStore } from './sessionStore.ts'

test('兼容会话按完整来源独立保管，不显示明文尾号，退出只删除对应服务器的会话', async () => {
  const server = 'https://sync.other.test'
  const other = `${server}:8443`
  await sessionStore.save(server, 'first-credential')
  expect(await sessionStore.read(other)).toBeNull()
  await sessionStore.save(other, 'second-credential')
  expect(await sessionStore.tails()).toEqual({ [server]: '', [other]: '' })
  expect(await sessionStore.read(server)).toBe('first-credential')
  await sessionStore.remove(server)
  expect(await sessionStore.read(server)).toBeNull()
  expect(await sessionStore.read(other)).toBe('second-credential')
  await sessionStore.remove(other)
})
