import { replyHeaders, requestHeaders, routeOf, swapKey } from './route.ts'
import { scopeNow } from './scope.ts'
import type { Secrets } from './secrets.ts'
import { SERVER_PATH, serverInfo } from './shared.ts'

const SESSION = 'x-yuibook-session'
const LOGIN = ['/api/auth/sign-in/email', '/api/links/use', '/api/auth/change-password']

export type SendOut = (url: string, init: RequestInit & { duplex?: 'half'; bypassCustomProtocolHandlers: true }) => Promise<Response>
interface Asked {
  method: string
  url: string
  headers: Headers
  body: ReadableStream<Uint8Array<ArrayBuffer>> | null
  /** 哪一页发的。只收本机的那一页 */
  from: string
}

/**
 * 主进程代网页发到别处的请求。发往哪里、带不带登录都在这里定，网页写的不算：
 * AI 服务一律不带 Cookie；没有选定的服务器只能问它是不是 YuiBook；选定的服务器才带登录。
 */
export function createRemote(deps: { secrets: Secrets; send: SendOut; origin: string }) {
  /** 这次打开期间确认过是 YuiBook 的 */
  const known = new Set<string>()
  const trusted = (server: string) => {
    const scope = scopeNow()
    return known.has(server) || scope?.server === server || scope?.servers.includes(server) === true
  }

  return async function remote(asked: Asked): Promise<Response> {
    if (asked.from !== deps.origin) return Response.error()
    const route = routeOf(asked.method, asked.url)
    if (!route || (route.kind === 'sync' && !trusted(route.server))) return Response.error()
    const headers = requestHeaders(asked.headers)
    let credentials: RequestCredentials = 'omit'
    if (asked.method !== 'OPTIONS') {
      if (route.kind === 'provider') {
        const space = scopeNow()?.space
        const key = swapKey(headers.get('authorization'), route.service, (service) => (space === undefined ? null : (deps.secrets.keys.read(space, service)?.value ?? null)))
        if (key) headers.set('authorization', key)
      } else if (route.kind === 'sync') {
        const scope = scopeNow()
        const handle = headers.get(SESSION)
        if (handle && handle !== 'request') {
          const value = deps.secrets.sessions.value(scope?.space ?? '', route.server, handle)
          if (!value) return Response.error()
          headers.set(SESSION, value)
        } else {
          credentials = 'include'
          // 录音标签自己加不了请求头。只给现在这个账号自己的录音补上备用登录
          const own = scope && route.server === scope.server && asked.method === 'GET' && route.path.startsWith(`/api/files/listen/${encodeURIComponent(scope.account)}/`) && deps.secrets.sessions.find(scope.space, route.server)
          if (own && own.account === scope.account && !handle) {
            const value = deps.secrets.sessions.value(scope.space, route.server, own.handle)
            if (value) {
              headers.set(SESSION, value)
              credentials = 'omit'
            }
          }
        }
      }
    }
    const reply = await deps.send(asked.url, {
      method: asked.method,
      headers,
      body: asked.body,
      ...(asked.body && { duplex: 'half' }),
      credentials,
      redirect: 'manual',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      // 网页放弃时，还没有回答的请求这里不知道，所以自己限时
      signal: AbortSignal.timeout(route.timeout),
      bypassCustomProtocolHandlers: true,
    })
    const shown = replyHeaders(reply.headers)
    if (route.kind === 'sync' && LOGIN.includes(route.path)) {
      const issued = shown.get(SESSION)
      if (issued) shown.set(SESSION, deps.secrets.sessions.issue(route.server, issued))
    }
    if (route.kind === 'handshake' && asked.method === 'GET' && asked.url === `${route.server}${SERVER_PATH}` && reply.ok) {
      const text = (await reply.text()).slice(0, 100_000)
      try {
        const info = serverInfo.parse(JSON.parse(text))
        if (info.url === route.server && info.trusted) known.add(route.server)
      } catch {
        // 不是 YuiBook，由网页说明原因
      }
      return new Response(text, { status: reply.status, headers: shown })
    }
    const empty = [101, 204, 205, 304].includes(reply.status) || asked.method === 'HEAD'
    if (empty) await reply.body?.cancel()
    return new Response(empty ? null : reply.body, { status: reply.status, statusText: reply.statusText, headers: shown })
  }
}
/** 服务器要跳去别处。检查地址时告诉网页有这回事，别的时候算连不上。去哪里都不说 */
export const redirected = (url: string): Response => (routeOf('GET', url)?.kind === 'handshake' ? new Response(null, { status: 302, headers: { 'access-control-allow-origin': '*' } }) : Response.error())
