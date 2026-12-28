import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { listAssets, readRange, serveLocal } from './local.ts'
import { createRemote, redirected } from './remote.ts'
import { endpointOf, replyHeaders, requestHeaders, routeOf, swapKey } from './route.ts'
import { setScope } from './scope.ts'
import { openSecrets } from './secrets.ts'
import { DESKTOP_ORIGIN, keyMark } from './shared.ts'

const SYNC = 'https://sync.example.com'
const OTHER = 'https://other.example.com'
let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yuibook-unit-'))
})
afterEach(() => {
  setScope(null)
  rmSync(root, { recursive: true, force: true })
})
const cipher = { ready: async () => true, lock: async (text: string) => Buffer.from(text).reverse(), open: async (data: Buffer) => Buffer.from(data).reverse().toString(), settled: async () => undefined }

test('只替网页发这几种请求：两家 AI 的固定接口、服务器的 /api/，别的地址、协议、端口写法都不发', () => {
  expect(routeOf('POST', 'https://openrouter.ai/api/v1/chat/completions')).toMatchObject({ kind: 'provider', service: 'openrouter' })
  expect(routeOf('POST', 'https://api.deepgram.com/v1/listen?model=nova-3')).toMatchObject({ kind: 'provider', service: 'deepgram' })
  expect(routeOf('OPTIONS', 'https://openrouter.ai/api/v1/audio/speech')).toMatchObject({ kind: 'provider' })
  expect(routeOf('GET', `${SYNC}/api/health`)).toMatchObject({ kind: 'handshake', server: SYNC })
  expect(routeOf('PUT', `${SYNC}/api/files/parts/abc`)).toMatchObject({ kind: 'sync', server: SYNC, path: '/api/files/parts/abc' })
  for (const [method, url] of [
    ['GET', 'https://openrouter.ai/api/v1/chat/completions'],
    ['POST', 'https://openrouter.ai/api/v1/credits'],
    ['GET', 'https://openrouter.ai/settings/keys'],
    ['GET', 'http://sync.example.com/api/health'],
    ['GET', 'https://user:pass@sync.example.com/api/health'],
    ['GET', `${SYNC}/index.html`],
    ['GET', `${SYNC}/api//evil`],
    ['POST', `${SYNC}/api/health`],
    ['TRACE', `${SYNC}/api/sync`],
    ['GET', `${DESKTOP_ORIGIN}/api/health`],
    ['GET', 'file:///C:/Windows/win.ini'],
    ['GET', 'not a url'],
  ] as const)
    expect(routeOf(method, url), `${method} ${url}`).toBeNull()
})

test('后台请求的地址写死，查询里不能夹带别的网址', () => {
  expect(endpointOf('openrouter', 'chat')).toBe('https://openrouter.ai/api/v1/chat/completions')
  expect(endpointOf('deepgram', 'listen', '?model=nova-3&language=ja')).toBe('https://api.deepgram.com/v1/listen?model=nova-3&language=ja')
  expect(endpointOf('openrouter', 'listen')).toBeNull()
  expect(endpointOf('deepgram', 'chat')).toBeNull()
  for (const bad of ['a=https://evil.test', 'a@evil', 'a\\b', 'a#b', 'a b']) expect(endpointOf('deepgram', 'listen', bad)).toBeNull()
})

test('请求头去掉 Cookie 和来源，回答只给网页本来读得到的', () => {
  const sent = requestHeaders(
    new Headers([
      ['cookie', 'a=1'],
      ['origin', 'https://evil.test'],
      ['sec-fetch-site', 'none'],
      ['content-type', 'application/json'],
      ['access-control-request-method', 'PUT'],
    ]),
  )
  expect(Object.fromEntries(sent)).toEqual({ origin: DESKTOP_ORIGIN, 'content-type': 'application/json', 'access-control-request-method': 'PUT' })
  const shown = replyHeaders(
    new Headers([
      ['set-cookie', 'a=1'],
      ['content-type', 'text/plain'],
      ['content-length', '10'],
      ['content-encoding', 'gzip'],
      ['x-secret', '1'],
      ['x-shown', '2'],
      ['access-control-expose-headers', 'X-Shown'],
      ['access-control-allow-origin', '*'],
    ]),
  )
  expect(Object.fromEntries(shown)).toEqual({ 'content-type': 'text/plain', 'x-shown': '2', 'access-control-expose-headers': 'X-Shown', 'access-control-allow-origin': '*' })
})

test('密钥的记号只能换成同一家服务的密钥，没有存过就不发', () => {
  const secret = (service: string) => (service === 'openrouter' ? 'real' : null)
  expect(swapKey(null, 'openrouter', secret)).toBeNull()
  expect(swapKey('Bearer typed-by-user', 'openrouter', secret)).toBe('Bearer typed-by-user')
  expect(swapKey(`Bearer ${keyMark('openrouter')}`, 'openrouter', secret)).toBe('Bearer real')
  expect(() => swapKey(`Bearer ${keyMark('openrouter')}`, 'deepgram', secret)).toThrow('keys.missing')
  expect(() => swapKey(`Token ${keyMark('deepgram')}`, 'deepgram', secret)).toThrow('keys.missing')
})

async function remoteWith(reply: (url: string, init: RequestInit) => Response = () => new Response('{}')) {
  const secrets = await openSecrets(join(root, 'secrets.bin'), cipher)
  const send = vi.fn(async (url: string, init: RequestInit) => reply(url, init))
  const remote = createRemote({ secrets, send, origin: DESKTOP_ORIGIN })
  const ask = (method: string, url: string, headers: Record<string, string> = {}, from = DESKTOP_ORIGIN) => remote({ method, url, headers: new Headers(headers), body: null, from })
  return { secrets, send, ask }
}
const failed = (r: Response) => r.type === 'error'

test('没有选定的服务器只能问它是不是 YuiBook；核对过地址和信任以后才能登录', async () => {
  let info: unknown = { app: 'yuibook', protocol: 1, version: '1', url: OTHER, trusted: true, features: [] }
  const { send, ask } = await remoteWith(() => new Response(JSON.stringify(info)))
  setScope({ space: '', server: '', account: '', servers: [] })
  expect(failed(await ask('POST', `${SYNC}/api/auth/sign-in/email`))).toBe(true)
  expect(send).not.toHaveBeenCalled()
  // 说自己是别的地址
  await ask('GET', `${SYNC}/api/server`)
  expect(send.mock.calls[0]?.[1].credentials).toBe('omit')
  expect(failed(await ask('POST', `${SYNC}/api/auth/sign-in/email`))).toBe(true)
  info = { ...(info as object), url: SYNC, trusted: false }
  await ask('GET', `${SYNC}/api/server`)
  expect(failed(await ask('POST', `${SYNC}/api/auth/sign-in/email`))).toBe(true)
  // 别处发来的请求一概不收
  expect(failed(await ask('GET', `${SYNC}/api/server`, {}, 'https://evil.test'))).toBe(true)
})

test('AI 请求不带 Cookie，换上真的密钥；服务器看不到密钥，也看不到别的账号的登录', async () => {
  const { secrets, send, ask } = await remoteWith()
  setScope({ space: 's1', server: SYNC, account: 'me', servers: [SYNC, OTHER] })
  await secrets.keys.save('s1', 'openrouter', 'sk-real')
  await secrets.keys.save('s2', 'deepgram', 'dg-other-account')
  await ask('POST', 'https://openrouter.ai/api/v1/chat/completions', { authorization: `Bearer ${keyMark('openrouter')}` })
  const [, init] = send.mock.calls[0] as [string, RequestInit]
  expect(init.credentials).toBe('omit')
  expect((init.headers as Headers).get('authorization')).toBe('Bearer sk-real')
  await expect(ask('POST', 'https://api.deepgram.com/v1/listen', { authorization: `Token ${keyMark('deepgram')}` })).rejects.toThrow('keys.missing')
  // 编出来的登录记号，或者给另一台服务器的，不发
  const handle = secrets.sessions.issue(SYNC, 'token-for-sync')
  expect(failed(await ask('GET', `${OTHER}/api/account`, { 'x-yuibook-session': handle }))).toBe(true)
  expect(failed(await ask('GET', `${SYNC}/api/account`, { 'x-yuibook-session': 'session-made-up' }))).toBe(true)
  send.mockClear()
  await ask('GET', `${SYNC}/api/account`, { 'x-yuibook-session': handle })
  const [, sent] = send.mock.calls[0] as [string, RequestInit]
  expect((sent.headers as Headers).get('x-yuibook-session')).toBe('token-for-sync')
})

test('登录的回答只给网页一个记号；录音标签只在读自己的录音时补上备用登录', async () => {
  const { secrets, send, ask } = await remoteWith(() => new Response('{}', { headers: { 'x-yuibook-session': 'the-token', 'access-control-expose-headers': 'x-yuibook-session' } }))
  setScope({ space: 's1', server: SYNC, account: 'me', servers: [SYNC] })
  const handle = (await ask('POST', `${SYNC}/api/auth/sign-in/email`)).headers.get('x-yuibook-session') ?? ''
  expect(handle).toMatch(/^session-[0-9a-f-]{36}$/)
  await secrets.sessions.hold(SYNC, 'me', handle)
  await secrets.sessions.bind('s1', SYNC, 'me', handle)
  send.mockClear()
  await ask('GET', `${SYNC}/api/files/listen/me/books/a.m4b`, { range: 'bytes=0-1' })
  await ask('GET', `${SYNC}/api/files/listen/someone/books/a.m4b`)
  await ask('GET', `${SYNC}/api/files/space`)
  const sent = send.mock.calls.map(([, init]) => [(init.headers as Headers).get('x-yuibook-session'), init.credentials])
  expect(sent).toEqual([
    ['the-token', 'omit'],
    [null, 'include'],
    [null, 'include'],
  ])
  expect(send.mock.calls.every(([url]) => !url.includes('the-token'))).toBe(true)
})

test('跳去别处的服务器只说“会跳走”，不说去了哪里；平时当作连不上', () => {
  const said = redirected(`${SYNC}/api/server`)
  expect(said.status).toBe(302)
  expect(said.headers.get('location')).toBeNull()
  expect(redirected(`${SYNC}/api/sync`).type).toBe('error')
})

test('本机只给打包好的文件：画面能刷新，没有登记的是 404，拼不出别处的路径，能分段读', async () => {
  const web = join(root, 'web')
  mkdirSync(join(web, 'assets'), { recursive: true })
  writeFileSync(join(web, 'index.html'), '<html>')
  writeFileSync(join(web, 'assets', 'a.bin'), '0123456789')
  writeFileSync(join(root, 'secret.txt'), 'no')
  const assets = listAssets(web)
  const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => serveLocal(assets, { method, url: `${DESKTOP_ORIGIN}${path}`, headers: new Headers(headers) })
  for (const page of ['/', '/favorites', '/settings', '/read/abc', '/read/abc/c001-0002']) expect(await (await get(page)).text(), page).toBe('<html>')
  for (const none of ['/api/health', '/sw.js', '/account.html', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%5c..%5csecret.txt', '/nothing']) expect((await get(none)).status, none).toBe(404)
  expect((await get('/%')).status).toBe(400)
  expect((await get('/', {}, 'POST')).status).toBe(405)
  const part = await get('/assets/a.bin', { range: 'bytes=2-4' })
  expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-4/10', '234'])
  expect(await (await get('/assets/a.bin', { range: 'bytes=-3' })).text()).toBe('789')
  expect((await get('/assets/a.bin', { range: 'bytes=20-' })).status).toBe(416)
  expect((await get('/assets/a.bin', {}, 'HEAD')).headers.get('content-length')).toBe('10')
  expect(readRange('bytes=5-2', 10)).toBe('bad')
  expect(readRange('items=1-2', 10)).toBe('bad')
})
