import { SERVER_PATH, serverInfo } from '@yuibook/shared'
import { afterEach, describe, expect, test } from 'vitest'
import { codeOf, Device, joined, PASSWORD, type Server, startServer, URL_HERE } from './testing/device.ts'

/** 应用装在另一个网址上，同步用这一台 */
const BOOKS = 'https://books.yui.test'
const FAR = 'https://reader.example.org'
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

describe('另一个主域名上的应用', () => {
  const cross = { 'sec-fetch-site': 'cross-site' }
  const session = (headers: Headers) => headers.getSetCookie().find((line) => line.includes('.session_token=')) ?? ''
  const partitioned = (headers: Headers) => {
    const cookie = session(headers)
    for (const attr of ['SameSite=None', 'Secure', 'HttpOnly', 'Partitioned', 'Path=/']) expect(cookie.split('; ')).toContain(attr)
    expect(cookie).not.toMatch(/SameSite=Lax|; Domain=/i)
    return cookie
  }

  test('受信任的跨站注册、续期、退出和重新登录都用同一份分区 Cookie', async () => {
    const server = await start({ url: 'https://sync.yui.test:8443', trustedOrigins: [FAR] })
    const app = new Device(server, 'ipad', FAR)
    const email = 'yui@example.com'
    const registration = await app.send('POST', '/api/links/use', { code: codeOf(server.accounts.invite()), email, password: PASSWORD }, cross)
    expect(registration.status).toBe(200)
    expect(cors(registration.headers)).toEqual([FAR, 'true'])
    expect(partitioned(registration.headers)).toMatch(/^__Secure-yuibook-8443\.session_token=.+; Max-Age=7776000/i)
    // 把这次登录的到期时间往前挪，下一次请求就会自动续期。
    server.db.prepare('UPDATE session SET expiresAt = ?').run(new Date(Date.now() + 86_400_000).toISOString())
    const renewed = await app.send('GET', '/api/account', undefined, cross)
    expect(renewed.body.email).toBe(email)
    expect(partitioned(renewed.headers)).toContain('Max-Age=')
    const logout = await app.send('POST', '/api/auth/sign-out', {}, cross)
    expect(partitioned(logout.headers)).toContain('Max-Age=0')
    expect(logout.headers.getSetCookie().length).toBeGreaterThan(1)
    expect((await app.send('GET', '/api/account', undefined, cross)).status).toBe(401)
    const login = await app.send('POST', '/api/auth/sign-in/email', { email, password: PASSWORD }, cross)
    expect(login.status).toBe(200)
    partitioned(login.headers)
    expect((await app.send('GET', '/api/sync/pull?after=0', undefined, cross)).status).toBe(200)
  })

  test('旧浏览器不说是否跨站时仍可从受信任的 HTTPS 应用登录，未授权的网站不行', async () => {
    const server = await start({ trustedOrigins: [FAR] })
    await joined(server, 'yui@example.com')
    partitioned((await new Device(server, 'ipad', FAR).signIn('yui@example.com')).headers)
    const refused = await new Device(server, 'ipad', EVIL).send('POST', '/api/auth/sign-in/email', { email: 'yui@example.com', password: PASSWORD }, cross)
    expect(refused.status).toBe(400)
    expect(refused.headers.getSetCookie()).toEqual([])
    expect(cors(refused.headers)).toEqual([null, null])
  })

  test('同源、同站与本机 HTTP 开发继续用原来的登录 Cookie', async () => {
    const server = await start({ trustedOrigins: [BOOKS] })
    const local = await start({ url: 'http://localhost:5182', trustedOrigins: ['http://localhost:5181'] })
    for (const [target, site, headers] of [
      [server, URL_HERE, {}],
      [server, BOOKS, { 'sec-fetch-site': 'same-site' }],
      [local, 'http://localhost:5181', cross],
    ] as const) {
      const app = new Device(target, 'ipad', site)
      const registered = await app.send('POST', '/api/links/use', { code: codeOf(target.accounts.invite()), email: `yui@${new URL(site).hostname}.example`, password: PASSWORD }, headers)
      expect(session(registered.headers)).toMatch(/SameSite=Lax/i)
      expect(session(registered.headers)).not.toMatch(/Partitioned/i)
    }
  })
})

describe('浏览器不收跨站 Cookie 时的登录', () => {
  const key = 'x-yuibook-session'
  const cross = { 'sec-fetch-site': 'cross-site' }
  const ask = { ...cross, [key]: 'request' }
  const user = { email: 'yui@example.com', password: PASSWORD }
  const login = '/api/auth/sign-in/email'
  const direct = (token: string) => ({ ...cross, [key]: token })
  const noToken = (headers: Headers) => {
    expect(headers.has(key)).toBe(false)
    expect(headers.has('access-control-expose-headers')).toBe(false)
  }
  const tokenFrom = (headers: Headers) => {
    expect(headers.get('access-control-expose-headers')).toBe(key)
    const token = headers.get(key)
    expect(!!token && headers.getSetCookie().some((c) => c.includes(`.session_token=${token};`))).toBe(true)
    return token as string
  }
  test('只有受信任的跨站 HTTPS 来源才看到兼容能力', async () => {
    const server = await start({ trustedOrigins: [FAR, BOOKS] })
    const offered = async (origin: string, site?: string) => {
      const reply = await server.app.request(`${server.url}${SERVER_PATH}`, { headers: { origin, ...(site && { 'sec-fetch-site': site }) } })
      noToken(reply.headers)
      return serverInfo.parse(await reply.json()).sessionHeader
    }
    expect(await offered(FAR, 'cross-site')).toBe(true)
    expect(await offered(FAR)).toBe(true)
    expect(await offered(BOOKS, 'same-site')).toBeUndefined()
    expect(await offered(EVIL, 'cross-site')).toBeUndefined()
    expect(await offered(URL_HERE)).toBeUndefined()
  })
  test('预检按需允许兼容头，不能用于未受信任的网站、外部授权和 MCP', async () => {
    const server = await start({ trustedOrigins: [FAR, BOOKS] })
    const allows = async (origin: string, path: string, extra: string, site?: string) => {
      const reply = await server.app.request(`${server.url}${path}`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': extra, ...(site && { 'sec-fetch-site': site }) } })
      return reply.headers.get('access-control-allow-headers')?.split(', ').includes(key) === true
    }
    expect(await allows(FAR, login, 'content-type, X-YuiBook-Session')).toBe(true)
    expect(await allows(BOOKS, login, key)).toBe(true)
    expect(await allows(BOOKS, login, key, 'same-site')).toBe(false)
    expect(await allows(FAR, '/api/sync/push', key)).toBe(true)
    expect(await allows(FAR, login, 'content-type')).toBe(false)
    expect(await allows(EVIL, login, key)).toBe(false)
    for (const path of ['/api/apps/ask', '/api/apps/answer', '/api/auth/oauth2/token', '/mcp']) expect(await allows(FAR, path, key), path).toBe(false)
  })
  test('在没有 Cookie 的情况下注册、同步、改密轮换和退出，都由原来的会话验证', async () => {
    const server = await start({ trustedOrigins: [FAR] })
    const app = new Device(server, 'ipad', FAR)
    const signup = await app.send('POST', '/api/links/use', { ...user, code: codeOf(server.accounts.invite()) }, ask)
    const first = tokenFrom(signup.headers)
    app.cookies.clear()
    expect((await app.send('GET', '/api/account', undefined, cross)).status).toBe(401)
    const account = await app.send('GET', '/api/account', undefined, direct(first))
    expect(account.body.email).toBe(user.email)
    noToken(account.headers)
    expect((await app.send('GET', '/api/sync/pull?after=0', undefined, direct(first))).status).toBe(200)
    const next = await app.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'new longer password', revokeOtherSessions: true }, direct(first))
    expect(next.status).toBe(200)
    const second = tokenFrom(next.headers)
    expect(first === second).toBe(false)
    // 即使浏览器还带着有效的 Cookie，失效的请求头也不能借到它。
    expect((await app.send('GET', '/api/account', undefined, direct(first))).status).toBe(401)
    app.cookies.clear()
    expect((await app.send('GET', '/api/account', undefined, direct(second))).status).toBe(200)
    const out = await app.send('POST', '/api/auth/sign-out', {}, direct(second))
    expect(out.status).toBe(200)
    noToken(out.headers)
    expect((await app.send('GET', '/api/account', undefined, direct(second))).status).toBe(401)
  })
  test('只有新登录成功且明确要求的跨站应用才拿到签名值，旧浏览器也能用', async () => {
    const server = await start({ trustedOrigins: [FAR, BOOKS] })
    await joined(server, user.email)
    const app = new Device(server, 'ipad', FAR)
    const signed = tokenFrom((await app.send('POST', login, user, { [key]: 'request' })).headers)
    app.cookies.clear()
    expect((await app.send('GET', '/api/account', undefined, { [key]: signed })).status).toBe(200)
    noToken((await app.send('POST', login, user, cross)).headers)
    noToken((await app.send('POST', login, { ...user, password: 'wrong password' }, ask)).headers)
    // 即使续期时会再次写 Cookie，也不能把浏览器里现有的登录读出来。
    server.db.prepare('UPDATE session SET expiresAt = ?').run(new Date(Date.now() + 86_400_000).toISOString())
    const renewal = await app.send('GET', '/api/account', undefined, ask)
    expect(renewal.status).toBe(200)
    expect(renewal.headers.has('set-cookie')).toBe(true)
    noToken(renewal.headers)
    const changed = await app.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: PASSWORD, revokeOtherSessions: true }, ask)
    expect(changed.status).toBe(200)
    noToken(changed.headers)
    for (const [origin, site] of [
      [URL_HERE, 'same-origin'],
      [BOOKS, 'same-site'],
      [EVIL, 'cross-site'],
    ] as const) {
      const browser = new Device(server, 'ipad', origin)
      const headers = { 'sec-fetch-site': site }
      const result = await browser.send('POST', login, user, { ...headers, [key]: 'request' })
      expect(result.status).toBe(origin === EVIL ? 400 : 200)
      noToken(result.headers)
      browser.cookies.clear()
      expect((await browser.send('GET', '/api/account', undefined, { ...headers, [key]: signed })).status).toBe(401)
    }
  })
  test('签名不对、带其他 Cookie 或只给会话编号都不能登录，也不能用于授权', async () => {
    const server = await start({ trustedOrigins: [FAR] })
    await joined(server, user.email)
    const app = new Device(server, 'ipad', FAR)
    const signed = tokenFrom((await app.send('POST', login, user, ask)).headers)
    const tampered = (signed[0] === 'a' ? 'b' : 'a') + signed.slice(1)
    for (const value of [tampered, signed.split('.')[0] as string, `${signed}; other=1`, `cookie=${signed}`, `${signed}, ${signed}`]) {
      const result = await app.send('GET', '/api/account', undefined, direct(value))
      expect(result.status).toBe(401)
      noToken(result.headers)
    }
    for (const path of ['/api/apps/ask', '/api/apps/answer']) {
      const result = await app.send('POST', path, { query: 'invalid' }, direct(signed))
      expect(result.status).toBe(400)
      noToken(result.headers)
    }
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
