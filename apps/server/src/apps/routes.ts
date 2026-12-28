import { requireMcpAuth } from '@better-auth/mcp'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { appAnswer, appAsk, appManual, appScopes, appsOpen, isLocalAddress } from '@yuibook/shared'
import { isAPIError } from 'better-auth/api'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { Refused } from '../auth/accounts.ts'
import { ACCOUNT_PAGE, type Auth, IP_HEADER, mcpAddress, tokenHash } from '../auth/index.ts'
import { type Env, read, requestJson } from '../auth/routes.ts'
import { report } from '../errors.ts'
import type { Changes } from '../mcp/changes.ts'
import { mcpServer } from '../mcp/tools.ts'
import type { Files } from '../sync/files.ts'
import type { Records } from '../sync/records.ts'
import type { Apps, Caller } from './apps.ts'
import { mayAsk, mayRegister, siteOf } from './sites.ts'

export const MCP_BYTES = 6_000_000
const TOKEN = '/api/auth/oauth2/token'
const REGISTER = '/api/auth/oauth2/register'
const REVOKE = '/api/auth/oauth2/revoke'
/** 外面的应用从它们自己的服务器发来的，不带 Cookie，靠令牌或密码 */
export const OUTSIDE = ['/mcp', TOKEN, REGISTER, REVOKE]
/** 用户同意给外面的应用看什么，只能在发令牌的这个网址上做。别的网站上的 YuiBook 也不行 */
export const ISSUER_ONLY = ['/api/apps/ask', '/api/apps/answer']
/** 一分钟最多登记几个应用 */
const PER_MINUTE = 5
const WAIT = { error: 'temporarily_unavailable', error_description: 'Too many registrations, try again in a minute' }

/** 只翻译授权库明确拒绝的请求。数据库故障等由应用统一处理。 */
function denied(error: unknown): never {
  if (!isAPIError(error) || error.statusCode < 400 || error.statusCode >= 500) throw error
  throw new Refused(error.statusCode === 429 ? 'tooFast' : error.statusCode === 401 ? 'signedOut' : 'badRequest')
}

/** 哪家的地址变了，看日志就知道要把谁加进 YUIBOOK_APP_SITES */
const strangers = (addresses: readonly string[]) => console.error(`已拒绝未知应用连接，来源域名：${[...new Set(addresses.map((a) => siteOf(a) ?? '（无效地址）'))].join('、').slice(0, 200)}`)
/** 同一个请求，换掉几样 */
const again = (from: Request, { url = from.url, body }: { url?: string; body?: string } = {}): Request => new Request(url, { method: from.method, headers: from.headers, ...(body !== undefined && { body }) })

export function appRoutes({ auth, apps, records, files, changes, mine, url, appSites }: { auth: Auth; apps: Apps; records: Records; files: Files; changes: Changes; mine: MiddlewareHandler<Env>; url: string; appSites: readonly string[] }) {
  const app = new Hono<Env>()

  // 说明文件：谁管授权、有哪些地址。Better Auth 做，网址在最上层
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/api/auth/jwks'])
    app.get(path, async (c) => {
      const reply = await auth.handler(c.req.raw)
      if (!reply.ok || !path.endsWith('authorization-server')) return reply
      const meta = (await reply.json()) as Record<string, unknown>
      for (const key of ['introspection_endpoint', 'introspection_endpoint_auth_methods_supported', 'introspection_endpoint_auth_signing_alg_values_supported', 'userinfo_endpoint', 'end_session_endpoint']) delete meta[key]
      return c.json(meta)
    })

  app.get('/api/auth/oauth2/authorize', (c) => {
    const to = new URL(c.req.url)
    const ask = to.searchParams
    if (!mayAsk(ask.get('client_id') ?? '', appSites)) {
      strangers([ask.get('client_id') ?? ''])
      return c.redirect(`${ACCOUNT_PAGE}?error=unknown_app`)
    }
    // 每次都让用户看一眼。没有写明给谁用的，就是给 /mcp；没有要“一直连着”的也给，不然过一小时就断
    if (ask.get('prompt')?.split(' ').includes('none')) return c.json({ error: 'consent_required' }, 400)
    ask.set('prompt', [...new Set([...(ask.get('prompt') ?? '').split(' ').filter(Boolean), 'consent'])].join(' '))
    if (!ask.has('resource')) ask.set('resource', mcpAddress(url))
    const wanted = (ask.get('scope') ?? '').split(' ').filter(Boolean)
    ask.set('scope', [...new Set([...(wanted.length ? wanted : appScopes), 'offline_access'])].join(' '))
    return auth.handler(again(c.req.raw, { url: to.href }))
  })

  app.post(TOKEN, async (c) => {
    const body = await c.req.text()
    const params = new URLSearchParams(body)
    const refresh = params.get('grant_type') === 'refresh_token'
    const given = params.getAll(refresh ? 'refresh_token' : 'code')
    const parent = given.length === 1 && apps.exchange(tokenHash(given[0] ?? ''), refresh ? 'refresh' : 'code')
    if (!parent) return c.json({ error: 'invalid_grant' }, 400)
    const reply = await auth.handler(again(c.req.raw, { body }))
    if (!reply.ok) return reply
    const made = (await reply.clone().json()) as { access_token: string; refresh_token?: string; expires_in?: number }
    if (!made.access_token || !apps.issued(parent, made)) return c.json({ error: 'invalid_grant' }, 400)
    return reply
  })
  app.post(REVOKE, async (c) => {
    const body = await c.req.text()
    const params = new URLSearchParams(body)
    const reply = await auth.handler(again(c.req.raw, { body }))
    const token = params.get('token')
    if (reply.ok && token) apps.revoke(tokenHash(token), params.get('client_id'))
    return reply
  })

  let lately: { ip: string; at: number }[] = []
  app.post(REGISTER, async (c) => {
    const now = Date.now()
    lately = lately.filter(({ at }) => at > now - 60_000)
    const ip = c.req.header(IP_HEADER) ?? ''
    if (lately.length >= 30 || lately.filter((r) => r.ip === ip).length >= PER_MINUTE) return c.json(WAIT, 429, { 'retry-after': '60' })
    lately.push({ at: now, ip })
    apps.sweep(now)
    const asked = (await requestJson(c)) as Record<string, unknown> | null
    const redirects = Array.isArray(asked?.redirect_uris) ? asked.redirect_uris.map(String) : []
    const strange = redirects.filter((r) => !mayRegister(r, appSites))
    if (!asked || !redirects.length || strange.length) {
      strangers(strange)
      return c.json({ error: 'invalid_redirect_uri', error_description: 'This server only accepts redirect URIs of known apps' }, 400)
    }
    // 只收用得到的几项。别的（例如退出时要通知的地址）会让服务器去连别人写的网址
    const kept = ['client_name', 'client_uri', 'redirect_uris', 'token_endpoint_auth_method', 'grant_types', 'response_types', 'application_type']
    return auth.handler(again(c.req.raw, { body: JSON.stringify(Object.fromEntries(kept.flatMap((k) => (asked[k] === undefined ? [] : [[k, asked[k]]])))) }))
  })

  const handler = createMcpHandler((ctx) => mcpServer(ctx.authInfo?.extra?.who as Caller, { records, files, changes }), { maxRequestBodySize: MCP_BYTES, onerror: (e) => report('/mcp', e) })
  const guarded = requireMcpAuth(
    auth,
    async (request, claims) => {
      const app = String(claims.azp ?? '')
      const who = apps.caller(String(claims.sub ?? ''), app, String(claims.scope ?? '').split(' '), tokenHash(request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''))
      // 断开了，或者总开关关了
      if (!who)
        return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'This connection has been turned off in YuiBook' }, id: null }), {
          status: 401,
          headers: { 'content-type': 'application/json', 'www-authenticate': `Bearer error="invalid_token", resource_metadata="${url}/.well-known/oauth-protected-resource/mcp"` },
        })
      return handler.fetch(request, { authInfo: { token: '', clientId: app, scopes: who.scopes, extra: { who } } })
    },
    { resource: mcpAddress(url), issuer: url, challengeScopes: appScopes },
  )
  app.all('/mcp', (c) => guarded(c.req.raw))

  // 下面是应用自己的画面用的
  app.post('/api/apps/ask', mine, async (c) => {
    const { query } = await read(c, appAsk)
    const asked = apps.asked(c.get('me'), query)
    // 只把通过 Better Auth 签名检查、且和登记的回调相符的网站给授权页。
    await auth.api.getOAuthClientPublicPrelogin({ headers: c.req.raw.headers, body: { client_id: new URLSearchParams(query).get('client_id') ?? '', oauth_query: query } }).catch((error: unknown) => {
      if (isAPIError(error) && error.statusCode === 401) throw new Refused('badRequest')
      return denied(error)
    })
    return c.json(asked)
  })
  app.post('/api/apps/answer', mine, async (c) => {
    const input = await read(c, appAnswer)
    const { query, allow, scopes } = input
    const me = c.get('me')
    const url = await apps.answer(
      me.id,
      input,
      () => apps.asked(me, query),
      async () => {
        const wanted = new URLSearchParams(query).get('scope')?.split(' ') ?? []
        const reply = await auth.api.oauth2Consent({ headers: c.req.raw.headers, body: { accept: allow, oauth_query: query, ...(allow && { scope: [...scopes, ...wanted.filter((s) => s === 'offline_access')].join(' ') }) } }).catch(denied)
        if (!reply || !('url' in reply) || typeof reply.url !== 'string') throw new Refused('badRequest')
        return reply.url
      },
    )
    return c.json({ url })
  })
  const view = (c: Context<Env>) => c.json(apps.view(c.get('me').id))
  app.get('/api/apps', mine, (c) => c.json(apps.view(c.get('me').id, c.req.query('before'), c.req.query('only'))))
  app.post('/api/apps/open', mine, async (c) => {
    apps.setOpen(c.get('me').id, (await read(c, appsOpen)).open)
    return view(c)
  })
  app.post('/api/apps/manual', mine, async (c) => {
    const { name, redirect } = await read(c, appManual)
    const made = await auth.api.createOAuthClient({ headers: c.req.raw.headers, body: { client_name: name, redirect_uris: [redirect], application_type: isLocalAddress(redirect) ? 'native' : 'web' } }).catch(denied)
    if (!made?.client_secret) throw new Refused('badRequest')
    return c.json({ id: made.client_id, secret: made.client_secret })
  })
  app.delete('/api/apps/:id', mine, (c) => {
    apps.disconnect(c.get('me').id, decodeURIComponent(c.req.param('id')))
    return view(c)
  })
  app.post('/api/apps/changes/:id/undo', mine, (c) => c.json({ kept: changes.undo(c.get('me').id, c.req.param('id')) }))
  return app
}
