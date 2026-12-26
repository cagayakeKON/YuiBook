import { SERVER_PATH, serverInfo } from '@yuibook/shared'
import { afterEach, describe, expect, test } from 'vitest'
import { codeOf, Device, joined, type Server, startServer, URL_HERE } from './testing/device.ts'

/** 应用装在另一个网址上，同步用这一台 */
const BOOKS = 'https://books.yui.test'
const EVIL = 'https://evil.yui.test'
const servers: Server[] = []
const start = async (place?: { url?: string; trustedOrigins?: string[] }) => {
  const server = await startServer(undefined, undefined, place)
  servers.push(server)
  return server
}
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})
const cors = (headers: Headers) => ['access-control-allow-origin', 'access-control-allow-credentials'].map((name) => headers.get(name))

describe('这是不是 YuiBook', () => {
  test('不用登录就能问；说明地址、合不合用；原来的 health 不变', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const ask = async (headers: Record<string, string>) => {
      const reply = await server.app.request(`${server.url}${SERVER_PATH}`, { headers })
      return { headers: reply.headers, body: serverInfo.parse(await reply.json()) }
    }
    expect((await ask({})).body).toEqual({ app: 'yuibook', protocols: [1], url: URL_HERE, trusted: true, site: null })
    const mine = await ask({ origin: BOOKS, 'sec-fetch-site': 'same-site' })
    expect(mine.body).toMatchObject({ trusted: true, site: 'same-site' })
    expect(cors(mine.headers)).toEqual([BOOKS, 'true'])
    // 不信任的也读得到这一句，才说得清楚要去加什么；但不能带登录
    const other = await ask({ origin: EVIL, 'sec-fetch-site': 'cross-site' })
    expect(other.body).toMatchObject({ trusted: false, site: 'cross-site' })
    expect(cors(other.headers)).toEqual([EVIL, null])
    expect(other.headers.get('cache-control')).toBe('no-store')
    const health = await server.app.request(`${server.url}/api/health`, { headers: { origin: EVIL } })
    expect(await health.json()).toEqual({ ok: true })
    expect(cors(health.headers)).toEqual([null, null])
  })
  test('带着登录去问，回答也一样，不说出是谁', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const yui = await joined(server, 'yui@example.com')
    const { body, headers } = await yui.send('GET', SERVER_PATH, undefined, { origin: EVIL })
    expect(JSON.stringify(body)).not.toContain('yui@example.com')
    expect(headers.getSetCookie()).toEqual([])
  })
})

describe('写明信任的另一个网址', () => {
  test('能登录、同步、退出；每个回答都写明只给它，出错的也读得到', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    await joined(server, 'yui@example.com')
    const books = new Device(server, 'ipad', BOOKS)
    const signedIn = await books.signIn('yui@example.com')
    expect(signedIn.status).toBe(200)
    expect(cors(signedIn.headers)).toEqual([BOOKS, 'true'])
    expect(signedIn.headers.get('vary')).toContain('Origin')
    expect((await books.send('GET', '/api/sync/pull?after=0')).status).toBe(200)
    const { epoch } = (await books.send('GET', '/api/sync/pull?after=0')).body
    const note = { collection: 'notes', id: 'n', seq: 0, at: 1, record: { id: 'n', v: 1, updatedAt: 1, text: '一' } }
    expect((await books.send('POST', '/api/sync/push', { epoch, changes: [note] })).body.saved).toHaveLength(1)
    expect(cors((await books.send('GET', '/api/files/listen/nobody/1')).headers)).toEqual([BOOKS, 'true'])
    const stream = await books.ask('GET', '/api/sync/stream')
    expect(cors(stream.headers)).toEqual([BOOKS, 'true'])
    await stream.body?.cancel()
    const tooBig = await books.send('POST', '/api/links/check', { code: 'x'.repeat(70_000) })
    expect([tooBig.status, ...cors(tooBig.headers)]).toEqual([400, BOOKS, 'true'])
    expect((await books.send('POST', '/api/auth/sign-out', {})).status).toBe(200)
    const out = await books.send('GET', '/api/account')
    expect([out.body, ...cors(out.headers)]).toEqual([{ problem: 'signedOut' }, BOOKS, 'true'])
  })
  test('邀请、重设密码的链接仍然是这台服务器自己的网址', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const link = server.accounts.invite()
    expect(link.url.startsWith(`${URL_HERE}/link#`)).toBe(true)
    expect((await new Device(server, 'ipad', BOOKS).useLink(codeOf(link), 'yui@example.com')).status).toBe(200)
  })
  test('预检只放行用得到的方法和请求头', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const ask = (origin: string, path: string) => server.app.request(`${server.url}${path}`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-yuibook-account' } })
    const good = await ask(BOOKS, '/api/sync/push')
    expect([good.status, ...cors(good.headers)]).toEqual([204, BOOKS, 'true'])
    expect(good.headers.get('access-control-allow-methods')).toBe('GET, POST, PUT, DELETE')
    expect(good.headers.get('access-control-allow-headers')).toBe('content-type, x-yuibook-device, x-yuibook-account')
    for (const [origin, path] of [
      [EVIL, '/api/sync/push'],
      ['null', '/api/sync/push'],
      [`${BOOKS}.evil.test`, '/api/sync/push'],
      ['http://books.yui.test', '/api/sync/push'],
      [BOOKS, '/api/apps/answer'],
      [BOOKS, '/api/auth/oauth2/token'],
      [BOOKS, '/mcp'],
    ] as const)
      expect(cors((await ask(origin, path)).headers), `${origin} ${path}`).toEqual([null, null])
  })
  test('没写的网站不能改东西，回答也读不到；授权的回答只收这个网址自己的', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const yui = await joined(server, 'yui@example.com')
    for (const origin of [EVIL, 'null', 'http://books.yui.test', `${BOOKS}:8443`]) {
      const reply = await yui.send('POST', '/api/auth/sign-out', {}, { origin })
      expect([reply.status, ...cors(reply.headers)], origin).toEqual([400, null, null])
      expect(cors((await yui.send('GET', '/api/account', undefined, { origin })).headers), origin).toEqual([null, null])
    }
    for (const path of ['/api/apps/ask', '/api/apps/answer']) expect((await yui.send('POST', path, { query: 'x' }, { origin: BOOKS })).status, path).toBe(400)
    expect((await yui.account()).email).toBe('yui@example.com')
  })
  test('没有写时，和以前一样谁都不收', async () => {
    const server = await start()
    const yui = await joined(server, 'yui@example.com')
    const reply = await yui.send('POST', '/api/auth/sign-out', {}, { origin: BOOKS })
    expect([reply.status, ...cors(reply.headers)]).toEqual([400, null, null])
  })
})

describe('同一台机器上两个端口', () => {
  test('Cookie 的名字分开，登录一个不会挤掉另一个', async () => {
    const [a, b] = [await start({ url: 'https://home.test' }), await start({ url: 'https://home.test:8443' })]
    const browser = await joined(a, 'yui@example.com')
    const other = await joined(b, 'yui@example.com')
    // 浏览器不分端口，两边的都会带上
    for (const [name, value] of other.cookies) browser.cookies.set(name, value)
    expect([...browser.cookies.keys()].sort()).toEqual(['__Secure-yuibook-8443.session_token', '__Secure-yuibook.session_token'])
    expect((await browser.account()).email).toBe('yui@example.com')
    const same = new Device(b)
    same.cookies = browser.cookies
    expect((await same.account()).devices[0]?.current).toBe(true)
    await browser.send('POST', '/api/auth/sign-out', {})
    expect((await same.account()).email).toBe('yui@example.com')
  })
  test('改名以前登录的还在；别的服务签的不认', async () => {
    const [a, b] = [await start({ url: 'http://localhost:18180' }), await start({ url: 'http://localhost:18190' })]
    const old = await joined(a, 'yui@example.com')
    const token = old.cookies.get('yuibook-18180.session_token') ?? ''
    expect(token).not.toBe('')
    const before = (server: Server) => {
      const device = new Device(server)
      device.cookies.set('yuibook.session_token', token)
      return device
    }
    expect((await before(a).account()).email).toBe('yui@example.com')
    expect((await before(b).send('GET', '/api/account')).body).toEqual({ problem: 'signedOut' })
    // 用旧名字的退出了，这一次登录就真的没有了
    await before(a).send('POST', '/api/auth/sign-out', {})
    expect((await old.send('GET', '/api/account')).body).toEqual({ problem: 'signedOut' })
  })
})
