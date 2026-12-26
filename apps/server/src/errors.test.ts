import Database from 'better-sqlite3'
import { afterEach, expect, test, vi } from 'vitest'
import { openDb } from './db/index.ts'
import { filesIn } from './sync/files.ts'
import { Device, joined, startServer } from './testing/device.ts'

const io = () => Object.assign(new Error('private path'), { code: 'EIO' })
const capture = () => vi.spyOn(console, 'error').mockImplementation(() => {})
vi.mock('node:zlib', async (original) => ({
  ...(await original<typeof import('node:zlib')>()),
  gunzip: (bytes: Uint8Array, _options: unknown, done: (e: Error) => void) => done(bytes.length ? io() : Object.assign(new Error('incomplete'), { code: 'Z_BUF_ERROR' })),
}))
afterEach(() => {
  vi.restoreAllMocks()
})

test('数据库设置失败时关闭刚打开的连接并保留根因', () => {
  const close = vi.spyOn(Database.prototype, 'close')
  vi.spyOn(Database.prototype, 'pragma').mockImplementationOnce(() => {
    throw io()
  })
  expect(() => openDb(':memory:')).toThrow('private path')
  expect(close).toHaveBeenCalledOnce()
})

test('坏的压缩包和服务端解压故障不可混淆', async ({ onTestFinished }) => {
  const db = openDb(':memory:')
  onTestFinished(() => {
    db.close()
  })
  const files = filesIn(db, '.', 1024)
  await expect(files.putPart('a', 'hash', new Uint8Array(), true)).rejects.toMatchObject({ problem: 'badRequest' })
  await expect(files.putPart('a', 'hash', new Uint8Array([1]), true)).rejects.toMatchObject({ code: 'EIO' })
})

test('原始录音段丢失时结束音频流并隐藏文件路径', async ({ onTestFinished }) => {
  const db = openDb(':memory:')
  onTestFinished(() => {
    db.close()
  })
  const files = filesIn(db, '.', 1024)
  db.exec(`INSERT INTO files VALUES ('a','audio',1,3,'audio/ogg','["missing"]');
           INSERT INTO parts VALUES ('a','missing',3,3,NULL,0)`)
  const log = capture()
  const audio = files.listen('a', 1)
  if (!audio) throw new Error('没有建立音频流')
  await expect(audio.read(0, 3).getReader().read()).rejects.toThrow('broken')
  expect(log.mock.calls).toEqual([['files.listen', 'ENOENT']])
})

test('JSON 格式错误保留各自协议，读取故障统一返回服务端错误', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const device = new Device(server)
  const log = capture()
  const paths = ['/api/links/check', '/api/auth/oauth2/register']
  const post = (path: string) => device.ask('POST', path, '{', { 'content-type': 'application/json', 'content-length': '1' })
  expect(await Promise.all(paths.map(async (path) => (await post(path)).json()))).toEqual([{ problem: 'badRequest' }, expect.objectContaining({ error: 'invalid_redirect_uri' })])
  log.mockClear()
  vi.spyOn(Request.prototype, 'text').mockRejectedValue(io())
  const replies = await Promise.all(paths.map(post))
  expect(replies.map((reply) => reply.status)).toEqual([500, 500])
  for (const reply of replies) expect(await reply.json()).toEqual({ problem: 'broken' })
  expect(log.mock.calls).toHaveLength(paths.length)
  for (const path of paths) expect(log).toHaveBeenCalledWith(`POST ${path}`, 'EIO')
})

test('认证库的拒绝响应读不出来时不归咎于用户输入', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const log = capture()
  vi.spyOn(Response.prototype, 'json').mockRejectedValueOnce(io())
  const reply = await new Device(server).signIn('missing@example.com')
  expect(reply).toMatchObject({ status: 500, body: { problem: 'broken' } })
  expect(log.mock.calls).toEqual([['POST /api/auth/sign-in/email', 'EIO']])
})

test('同步通知在响应开始后出现故障只记录脱敏信息并关闭流', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const device = await joined(server, 'yui@example.com')
  const log = capture()
  vi.spyOn(server.accounts, 'isIn').mockImplementationOnce(() => {
    throw io()
  })
  const reply = await device.ask('GET', '/api/sync/stream')
  expect(await reply.text()).toBe('')
  expect(log.mock.calls).toEqual([['sync.stream', 'EIO']])
})
