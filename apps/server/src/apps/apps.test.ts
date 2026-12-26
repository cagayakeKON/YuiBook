import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FetchApp } from '../auth/index.ts'
import { prepareRestoredCopy } from '../db/restore.ts'
import { codeOf, Device, joined, PASSWORD, type Server, startServer, URL_HERE } from '../testing/device.ts'
import { CHATGPT, CLAUDE, GEMINI, Outside } from '../testing/outside.ts'

const EMAIL = 'yui@example.com'
let server: Server
let yui: Device
const fetchApp = vi.fn<FetchApp>()
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  server = await startServer(fetchApp)
  yui = await joined(server, EMAIL)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  fetchApp.mockReset()
  server.db.close()
})
const view = async (device = yui) => (await device.send('GET', '/api/apps')).body
const details = async (query: string, device = yui) => (await device.send('POST', '/api/apps/ask', { query })).body
const count = (table: string) => server.db.prepare<[], { n: number }>(`SELECT count(*) AS n FROM ${table}`).get()?.n
const refresh = async (app: Outside, token = app.saved?.refresh_token ?? '') => {
  const reply = await app.fetch(`${URL_HERE}/api/auth/oauth2/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token, client_id: app.known?.client_id ?? '', resource: `${URL_HERE}/mcp` }) })
  return { status: reply.status, body: (await reply.json()) as { access_token: string; refresh_token: string } }
}
const call = (token: string) => server.app.request(`${URL_HERE}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })
/** 走到问用户的那一步 */
async function asked(app: Outside, device = yui, change: (q: URLSearchParams) => void = () => {}) {
  if (!app.asking) await app.begin(device)
  if (!app.asking) throw new Error('没有收到授权地址')
  const url = new URL(app.asking)
  change(url.searchParams)
  const page = await device.send('GET', url.pathname + url.search)
  const to = new URL(page.headers.get('location') ?? '', URL_HERE)
  return { to, query: to.search.slice(1) }
}

test('在恢复副本停用备份中的密码、会话、一次性链接和令牌，管理员可以重设', async () => {
  const app = new Outside(server, 'Claude', CLAUDE)
  await app.connect(yui)
  const old = codeOf(server.accounts.invite())
  const before = (await yui.send('GET', '/api/files?after=0')).body.epoch
  prepareRestoredCopy(server.db)
  expect((await yui.send('GET', '/api/account')).status).toBe(401)
  expect((await yui.signIn(EMAIL)).status).not.toBe(200)
  expect((await yui.useLink(old, 'x@example.com')).status).toBe(410)
  expect((await refresh(app)).status).toBe(400)
  expect((await call(app.saved?.access_token ?? '')).status).toBe(401)
  expect((await yui.useLink(codeOf(server.accounts.resetLink({ email: EMAIL })), undefined, 'a different password')).status).toBe(200)
  expect((await yui.send('GET', '/api/files?after=0')).body.epoch).not.toBe(before)
})
test('模拟客户端只接受跳转授权，登记之前的网络错误原样报告', async () => {
  const app = new Outside(server, 'Claude', CLAUDE)
  vi.spyOn(app, 'fetch').mockRejectedValue(new Error('network unavailable'))
  await expect(asked(app)).rejects.toThrow('network unavailable')
})

describe('连上', () => {
  test('自己来登记（Claude、ChatGPT、Gemini），用户点允许，就能用；只看得到允许了的工具', async () => {
    for (const [name, site, company] of [
      ['Claude', CLAUDE, 'Anthropic'],
      ['ChatGPT', CHATGPT, 'OpenAI'],
      ['Gemini', GEMINI, 'Google'],
    ] as const) {
      const app = new Outside(server, name, site)
      await app.connect(yui)
      expect((await app.tools()).map((t) => t.name)).toEqual(['books_list', 'favorites_search', 'words_list', 'lookups_list', 'favorites_add'])
      const { query } = await asked(app)
      expect((await yui.send('POST', '/api/apps/ask', { query })).body).toMatchObject({ name, site: new URL(site).hostname, company, scopes: ['records:read', 'records:add', 'records:edit', 'text:read'], email: EMAIL, open: true })
    }
    expect((await view()).apps.map((a: { name: string }) => a.name).sort()).toEqual(['ChatGPT', 'Claude', 'Gemini'])
  })
  test('拿自己的网址当编号的（Claude Code、ChatGPT）：去它的网站看它是谁，不用登记', async () => {
    const id = 'https://claude.ai/oauth/claude-code-client-metadata'
    fetchApp.mockImplementation(async () =>
      Response.json({ client_id: id, client_name: 'Claude Code', client_uri: 'https://claude.ai', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
    )
    const app = new Outside(server, 'Claude Code', 'http://localhost:53682/callback', { url: id })
    await app.connect(yui)
    expect(app.known?.client_id).toBe(id)
    expect((await app.use('books_list')).said).toEqual([])
    const { query } = await asked(app)
    expect((await yui.send('POST', '/api/apps/ask', { query })).body).toMatchObject({ name: 'Claude Code', site: null, company: 'Anthropic' })
  })
  test('手动登记：用给的编号和密码连；密码不对的不行；别人不能用它', async () => {
    const { body: keys } = await yui.send('POST', '/api/apps/manual', { name: '我的 Gemini', redirect: GEMINI })
    expect((await view()).apps).toMatchObject([{ id: keys.id, name: '我的 Gemini', waiting: true, usedAt: null }])
    await new Outside(server, 'x', GEMINI, { keys }).connect(yui)
    expect((await view()).apps).toMatchObject([{ id: keys.id, name: '我的 Gemini', waiting: false }])
    await expect(new Outside(server, 'x', GEMINI, { keys: { ...keys, secret: 'guess' } }).connect(yui)).rejects.toThrow()
    const other = await joined(server, 'other@example.com')
    await expect(new Outside(server, 'x', GEMINI, { keys }).connect(other)).rejects.toThrow('notFound')
    expect((await yui.send('POST', '/api/apps/manual', { name: 'x', redirect: 'http://localhost:9/cb' })).status).toBe(200)
    expect((await yui.send('POST', '/api/apps/manual', { name: 'x', redirect: 'http://example.com/cb' })).status).toBe(400)
    server.db.prepare("DELETE FROM oauthClient WHERE name = 'x'").run()
    // 断开就整个不要了
    expect((await yui.send('DELETE', `/api/apps/${keys.id}`)).body.apps).toEqual([])
    expect(count('oauthClient')).toBe(0)
  })
  test('没有登录的先到登录的画面，登录以后接着用同一串', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await yui.send('POST', '/api/apps/open', { open: true })
    const fresh = new Device(server)
    const { to, query } = await asked(app, fresh)
    expect(to.pathname).toBe('/account.html')
    expect((await fresh.send('POST', '/api/apps/ask', { query })).status).toBe(401)
    await fresh.signIn(EMAIL)
    expect((await fresh.send('POST', '/api/apps/answer', { query, allow: true, scopes: ['records:read'], enable: false, revision: (await details(query, fresh)).revision })).body.url).toMatch(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=/)
  })
  test('不允许：跳回去说没有同意，什么都没有留下', async () => {
    const { query } = await asked(new Outside(server, 'Claude', CLAUDE))
    await yui.send('POST', '/api/apps/open', { open: true })
    server.db.exec('DELETE FROM oauthConsent')
    const { body } = await yui.send('POST', '/api/apps/answer', { query, allow: false, scopes: [], enable: false, revision: (await details(query)).revision })
    expect(body.url).toMatch(/error=access_denied/)
    expect((await view()).apps).toEqual([])
  })
})

describe('不让连的', () => {
  test('登记和授权遇到数据库故障时报告服务端错误，日志只写路由和错误类别', async () => {
    const { query } = await asked(new Outside(server, 'Claude', CLAUDE))
    server.db.exec(`
      DELETE FROM oauthConsent;
      CREATE TEMP TRIGGER registrationFailed BEFORE INSERT ON oauthClient BEGIN SELECT RAISE(ABORT, 'private failure details'); END;
      CREATE TEMP TRIGGER consentFailed BEFORE INSERT ON oauthConsent BEGIN SELECT RAISE(ABORT, 'private failure details'); END;
    `)
    const registered = await yui.send('POST', '/api/apps/manual', { name: '我的应用', redirect: GEMINI })
    const allowed = await yui.send('POST', '/api/apps/answer', { query, allow: true, scopes: ['records:read'], enable: false, revision: (await details(query)).revision })
    for (const reply of [registered, allowed]) expect([reply.status, reply.body]).toEqual([500, { problem: 'broken' }])
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(logged).toContain('POST /api/apps/manual')
    expect(logged).toContain('POST /api/apps/answer')
    expect(logged).not.toContain('private failure details')
  })
  test('要跳到不认识的网站的，不给登记；一分钟最多五个', async () => {
    const register = (redirect: unknown) => server.app.request(`${URL_HERE}/api/auth/oauth2/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: redirect, token_endpoint_auth_method: 'none' }) })
    for (const bad of [['https://evil.example/cb'], ['http://claude.ai/cb'], [CLAUDE, 'https://evil.example/cb']]) expect((await register(bad)).status, String(bad)).toBe(400)
    expect(count('oauthClient')).toBe(0)
    expect((await register(['http://127.0.0.1:9/cb'])).status).toBe(201)
    expect((await register([CLAUDE])).status).toBe(201)
    expect((await register([CLAUDE])).status).toBe(429)
    const other = await server.app.request(`${URL_HERE}/api/auth/oauth2/register`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.2.0.2' }, body: JSON.stringify({ client_name: 'Normal', redirect_uris: [CHATGPT], token_endpoint_auth_method: 'none' }) })
    expect(other.status).toBe(201)
  })
  test('登记时夹带的别的东西不要：退出时要通知的地址会让服务器去连别人写的网址', async () => {
    await server.app.request(`${URL_HERE}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CLAUDE], token_endpoint_auth_method: 'none', backchannel_logout_uri: 'https://evil.example/', jwks_uri: 'https://evil.example/jwks' }),
    })
    expect(JSON.stringify(server.db.prepare('SELECT * FROM oauthClient').all())).not.toContain('evil')
    expect(count('oauthClient')).toBe(1)
  })
  test('编号写成不认识的网站，或者内网的地址：不去看，直接说不行', async () => {
    for (const id of ['https://evil.example/client.json', 'https://127.0.0.1/client.json', 'http://claude.ai/client.json']) {
      const reply = await yui.send('GET', `/api/auth/oauth2/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: CLAUDE })}`)
      expect(reply.headers.get('location')).toBe('/account.html?error=unknown_app')
    }
    expect(fetchApp).not.toHaveBeenCalled()
  })
  test('改过的跳转地址、改过的那一串、过了十分钟的，都不收', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    const wrong = await asked(app, yui, (q) => q.set('redirect_uri', 'https://claude.ai/other'))
    expect(wrong.to.href).not.toContain('sig=')
    const { query } = await asked(app)
    const { revision } = await details(query)
    const answer = async (q: string) => (await yui.send('POST', '/api/apps/answer', { query: q, allow: true, scopes: ['records:read'], enable: false, revision })).status
    expect(await answer(query.replace('state=state-1', 'state=state-2'))).toBe(400)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
    expect(await answer(query)).toBe(400)
  })
  test('未申请的权限不能加上，总开关关闭时必须同时明确同意开启', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    const { query } = await asked(app, yui, (q) => q.set('scope', 'records:read'))
    const answer = async () => (await yui.send('POST', '/api/apps/answer', { query, allow: true, scopes: ['records:read', 'records:edit'], enable: false, revision: (await details(query)).revision })).status
    expect(await answer()).toBe(400)
    await yui.send('POST', '/api/apps/open', { open: false })
    expect((await yui.send('POST', '/api/apps/answer', { query, allow: true, scopes: ['records:read'], enable: false, revision: (await details(query)).revision })).status).toBe(400)
  })
  test('用不到的接口都没有开', async () => {
    for (const path of ['introspect', 'userinfo', 'create-client', 'end-session', 'consent', 'delete-consent']) expect((await yui.send('POST', `/api/auth/oauth2/${path}`, {})).status, path).toBe(404)
  })
})

describe('一次确认开启并授权', () => {
  const answer = (query: string, revision: string, allow = true) => yui.send('POST', '/api/apps/answer', { query, revision, allow, enable: allow, scopes: allow ? ['records:add'] : [] })
  test('拒绝保持关闭，成功后只恢复既有授权，重复请求不再发码，未连接登记不算旧授权', async () => {
    const old = new Outside(server, 'Claude', CLAUDE)
    await old.connect(yui, ['records:add'])
    const oldToken = old.saved?.access_token ?? ''
    await yui.send('POST', '/api/apps/manual', { name: 'waiting', redirect: GEMINI })
    const first = await asked(new Outside(server, 'Gemini', GEMINI))
    await yui.send('POST', '/api/apps/open', { open: false })
    const before = await details(first.query)
    expect(before).toMatchObject({ open: false, previous: [], existing: [{ name: 'Claude', scopes: ['records:add'] }] })
    expect((await answer(first.query, before.revision, false)).status).toBe(200)
    expect((await call(oldToken)).status).toBe(401)
    expect(await details(first.query)).toMatchObject({ status: 'denied', open: false })
    const { query } = await asked(new Outside(server, 'ChatGPT', CHATGPT))
    await yui.send('POST', '/api/apps/open', { open: false })
    const { revision } = await details(query)
    expect((await answer(query, revision)).body.url).toContain('code=')
    expect(await details(query)).toMatchObject({ status: 'approved', open: true, previous: ['records:add'] })
    expect((await answer(query, revision)).status).toBe(400)
    expect((await call(oldToken)).status).toBe(200)
  })
  test('没有勾选、另一台设备确认关闭、授权写入期间撤回开启意图，都不恢复权限', async () => {
    const { query } = await asked(new Outside(server, 'Claude', CLAUDE))
    await yui.send('POST', '/api/apps/open', { open: false })
    const { revision } = await details(query)
    expect((await yui.send('POST', '/api/apps/answer', { query, revision, allow: true, enable: true, scopes: [] })).status).toBe(400)
    const other = new Device(server)
    await other.signIn(EMAIL)
    await other.send('POST', '/api/apps/open', { open: false })
    expect((await answer(query, revision)).status).toBe(400)
    server.db.exec('CREATE TEMP TRIGGER cancelled AFTER INSERT ON oauthConsent BEGIN UPDATE app_approvals SET cancelled=1; END;')
    expect((await answer(query, (await details(query)).revision)).status).toBe(400)
    expect(await view()).toMatchObject({ open: false, apps: [] })
    expect(count('app_approvals')).toBe(0)
  })
  test('授权后生成回跳码失败，不保留半成品或开启总开关', async () => {
    const { query } = await asked(new Outside(server, 'Claude', CLAUDE))
    await yui.send('POST', '/api/apps/open', { open: false })
    const { revision } = await details(query)
    server.db.exec("CREATE TEMP TRIGGER codeFailed BEFORE INSERT ON verification BEGIN SELECT RAISE(ABORT, 'code failed'); END;")
    expect((await answer(query, revision)).status).not.toBe(200)
    expect(await view()).toMatchObject({ open: false, apps: [] })
    expect(count('app_approvals')).toBe(0)
  })
  test('已经写入新授权，开启失败时恢复上次权限，仍保持关闭', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui, ['records:read'])
    const { query } = await asked(app)
    await yui.send('POST', '/api/apps/open', { open: false })
    server.db.exec("CREATE TEMP TRIGGER noOpen BEFORE INSERT ON app_doors BEGIN SELECT RAISE(ABORT, 'door failed'); END;")
    const before = await details(query)
    expect(before).toMatchObject({ existing: [], previous: ['records:read'] })
    expect((await answer(query, before.revision)).status).toBe(500)
    expect(await details(query)).toMatchObject({ status: 'new', open: false, previous: ['records:read'] })
    expect(count('app_approvals')).toBe(0)
  })
})

describe('令牌', () => {
  test('没有令牌、乱写的、过期的都是 401，写明去哪里授权', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const token = app.saved?.access_token ?? ''
    expect((await call(token)).status).toBe(200)
    const reply = await call('nothing')
    expect(reply.status).toBe(401)
    expect(reply.headers.get('www-authenticate')).toContain(`${URL_HERE}/.well-known/oauth-protected-resource/mcp`)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 3600_000 })
    expect((await call(token)).status).toBe(401)
  })
  test('登录用的 Cookie 不能当令牌', async () => {
    expect((await yui.send('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401)
  })
  test('断开、关掉总开关：已经发出去的令牌马上没有用，也换不到新的', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const token = app.saved?.access_token ?? ''
    await yui.send('POST', '/api/apps/open', { open: false })
    expect((await call(token)).status).toBe(401)
    await yui.send('POST', '/api/apps/open', { open: true })
    expect((await call(token)).status).toBe(200)
    expect((await yui.send('DELETE', `/api/apps/${app.known?.client_id}`)).body.apps).toEqual([])
    expect((await call(token)).status).toBe(401)
    expect((await refresh(app)).status).toBe(400)
  })
  test('断开后同一个客户端立即重连，旧令牌和刷新请求都失效', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const old = app.saved
    expect((await yui.send('DELETE', `/api/apps/${app.known?.client_id}`)).status).toBe(200)
    app.saved = undefined
    await app.connect(yui)
    expect((await call(old?.access_token ?? '')).status).toBe(401)
    expect((await refresh(app, old?.refresh_token)).status).toBe(400)
    expect((await call(app.tokens()?.access_token ?? '')).status).toBe(200)
  })
  test('授权码还未换令牌就断开，再次授权也用不了旧码', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    const first = await app.begin(yui)
    const back = await app.allowedOn(yui, ['records:edit'])
    expect((await yui.send('DELETE', `/api/apps/${app.known?.client_id}`)).status).toBe(200)
    const second = new Outside(server, 'Claude', CLAUDE)
    second.known = app.known
    await second.connect(yui, ['records:add'])
    await expect(first.finishAuth(back.searchParams)).rejects.toThrow()
    expect((await call(second.saved?.access_token ?? '')).status).toBe(200)
  })
  test('授权发现只列可用端点，应用主动撤销刷新令牌会使本轮访问一起失效', async () => {
    const meta = (await (await server.app.request(URL_HERE + '/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>
    expect(meta.revocation_endpoint).toBe(URL_HERE + '/api/auth/oauth2/revoke')
    for (const k of ['introspection_endpoint', 'userinfo_endpoint', 'end_session_endpoint']) expect(meta[k]).toBeUndefined()
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const reply = await app.fetch(String(meta.revocation_endpoint), { method: 'POST', body: new URLSearchParams({ client_id: app.known?.client_id ?? '', token: app.saved?.refresh_token ?? '', token_type_hint: 'refresh_token' }) })
    expect(reply.ok).toBe(true)
    expect((await call(app.saved?.access_token ?? '')).status).toBe(401)
    expect((await refresh(app)).status).toBe(400)
  })
  test('刷新丢响应允许短时间重试，窗口不随重试延长', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now })
    const fresh = await refresh(app)
    expect(fresh.status).toBe(200)
    vi.setSystemTime(now + 20000)
    const retry = await refresh(app)
    expect(retry.status).toBe(200)
    expect(retry.body.refresh_token).toBe(fresh.body.refresh_token)
    vi.setSystemTime(now + 31000)
    expect((await refresh(app)).status).toBe(400)
    expect((await refresh(app, fresh.body.refresh_token)).status).toBe(200)
  })
  test('暂停中刷新不延长有效期，过期后重开无效', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const day = 86400000
    const now = Date.now()
    await yui.send('POST', '/api/apps/open', { open: false })
    vi.useFakeTimers({ toFake: ['Date'], now: now + 89 * day })
    const renewed = await refresh(app)
    expect(renewed.status).toBe(200)
    expect((await call(renewed.body.access_token)).status).toBe(401)
    vi.setSystemTime(now + 91 * day)
    await yui.signIn(EMAIL)
    await yui.send('POST', '/api/apps/open', { open: true })
    expect((await refresh(app, renewed.body.refresh_token)).status).toBe(400)
    expect((await view()).apps).toHaveLength(0)
  })
  test('重新连一次、少给一样：原来的令牌也跟着变少', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui, ['records:read', 'records:add', 'records:edit'])
    const old = app.saved?.access_token ?? ''
    const names = async () => (await (await call(old)).text()).match(/"name":"\w+"/g)?.length
    expect(await names()).toBe(7)
    app.saved = undefined
    await app.connect(yui, ['records:read'])
    expect(await names()).toBe(4)
  })
  test('动态登记即使使用 Google 回调也必须轮换，期限照样延长', async () => {
    const claude = new Outside(server, 'Claude', CLAUDE)
    await claude.connect(yui)
    const first = await refresh(claude)
    expect(first.status).toBe(200)
    expect(first.body.refresh_token).not.toBe(claude.saved?.refresh_token)

    const gemini = new Outside(server, 'Gemini', GEMINI)
    await gemini.connect(yui)
    const until = () => server.db.prepare<[string], { expiresAt: string }>('SELECT max(expiresAt) AS expiresAt FROM oauthRefreshToken WHERE clientId = ?').get(gemini.known?.client_id ?? '')?.expiresAt
    const before = Date.parse(until() ?? '')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 24 * 3600_000 })
    for (let i = 0; i < 3; i++) {
      const again = await refresh(gemini)
      expect(again.body.refresh_token).not.toBe(gemini.saved?.refresh_token)
      if (gemini.saved) gemini.saved.refresh_token = again.body.refresh_token
      expect((await call(again.body.access_token)).status).toBe(200)
      vi.setSystemTime(Date.now() + 24 * 3600_000)
    }
    expect(Date.parse(until() ?? '') - before).toBeGreaterThan(2 * 24 * 3600_000)
  })
  test('这台设备退出登录，连着的应用不断；重设密码全部断开', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    await yui.send('POST', '/api/auth/sign-out')
    const { body } = await refresh(app)
    expect((await call(body.access_token)).status).toBe(200)
    await new Device(server).useLink(codeOf(server.accounts.resetLink({ email: EMAIL })), undefined, `${PASSWORD}2`)
    expect((await call(body.access_token)).status).toBe(401)
    expect(count('oauthRefreshToken')).toBe(0)
  })
  test('重设密码最后断开授权失败，前面的修改全部回滚，原链接可以重试', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    const code = codeOf(server.accounts.resetLink({ email: EMAIL }))
    server.db.exec("CREATE TEMP TRIGGER revokeFailed BEFORE DELETE ON oauthConsent BEGIN SELECT RAISE(ABORT, 'revoke failed'); END")
    await expect(server.accounts.useLink(code, undefined, `${PASSWORD}2`)).rejects.toThrow('revoke failed')
    server.db.exec('DROP TRIGGER revokeFailed')
    expect((await yui.account()).email).toBe(EMAIL)
    expect((await new Device(server).signIn(EMAIL)).status).toBe(200)
    expect((await app.use('books_list')).said).toEqual([])
    expect((await new Device(server).useLink(code, undefined, `${PASSWORD}2`)).status).toBe(200)
    expect(count('oauthConsent')).toBe(0)
    expect(count('oauthRefreshToken')).toBe(0)
  })
  test('登记了一天没有人同意的删掉，连着的留下', async () => {
    const app = new Outside(server, 'Claude', CLAUDE)
    await app.connect(yui)
    await asked(new Outside(server, 'Claude', CLAUDE), new Device(server))
    expect(count('oauthClient')).toBe(2)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 3600_000 })
    await asked(new Outside(server, 'ChatGPT', CHATGPT), new Device(server))
    expect(server.db.prepare('SELECT name FROM oauthClient ORDER BY createdAt').all()).toEqual([{ name: 'Claude' }, { name: 'ChatGPT' }])
  })
})
