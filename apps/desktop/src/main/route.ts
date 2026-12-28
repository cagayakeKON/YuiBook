import { DESKTOP_ORIGIN, DESKTOP_SERVICES, type DesktopService, keyMark, readAddress, SERVER_PATH } from './shared.ts'

/** 主进程替网页发出去的请求只有这几种，别的一律不发 */
export type Route =
  | { kind: 'provider'; service: DesktopService; timeout: number }
  /** 还没有选定的服务器：只问它是不是 YuiBook，不带登录 */
  | { kind: 'handshake'; server: string; timeout: number }
  | { kind: 'sync'; server: string; path: string; timeout: number }

const PROVIDERS: Record<DesktopService, { origin: string; paths: Record<string, readonly string[]> }> = {
  openrouter: { origin: 'https://openrouter.ai', paths: { '/api/v1/chat/completions': ['POST'], '/api/v1/audio/speech': ['POST'], '/api/v1/decisions': ['POST'], '/api/v1/generation': ['GET'], '/api/v1/models': ['GET'], '/api/v1/key': ['GET'] } },
  deepgram: { origin: 'https://api.deepgram.com', paths: { '/v1/listen': ['POST'] } },
}
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS']
/** 换服务器时，能不能连上由这两个接口说，不等很久 */
const HANDSHAKE = [SERVER_PATH, '/api/health']

export function routeOf(method: string, address: string): Route | null {
  if (!URL.canParse(address) || !METHODS.includes(method)) return null
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.username || url.password || url.origin === DESKTOP_ORIGIN) return null
  for (const service of DESKTOP_SERVICES) {
    const { origin, paths } = PROVIDERS[service]
    if (url.origin !== origin) continue
    const allowed = paths[url.pathname]
    return allowed && (method === 'OPTIONS' || allowed.includes(method)) ? { kind: 'provider', service, timeout: 300_000 } : null
  }
  if (readAddress(url.origin).origin !== url.origin || !url.pathname.startsWith('/api/') || url.pathname.includes('//')) return null
  if (HANDSHAKE.includes(url.pathname)) return ['GET', 'OPTIONS'].includes(method) ? { kind: 'handshake', server: url.origin, timeout: 15_000 } : null
  return { kind: 'sync', server: url.origin, path: url.pathname, timeout: 180_000 }
}

/** 后台请求的完整地址。查询只能是参数，不能改成别处 */
export function endpointOf(service: DesktopService, operation: 'chat' | 'speech' | 'listen', query = ''): string | null {
  const path = service === 'openrouter' ? { chat: '/api/v1/chat/completions', speech: '/api/v1/audio/speech', listen: '' }[operation] : operation === 'listen' ? '/v1/listen' : ''
  if (!path) return null
  const clean = query.trim().replace(/^\?/, '')
  if (/:\/\/|[@\\#\s]/.test(clean)) return null
  return `${PROVIDERS[service].origin}${path}${clean ? `?${clean}` : ''}`
}

const FORBIDDEN = /^(?:host|cookie|connection|proxy-.*|sec-.*|origin|referer|content-length|transfer-encoding|upgrade|te|trailer|keep-alive|expect)$/i
/** 网页写的请求头照样带上，来源由主进程写。Cookie 只能由系统的登录记录决定 */
export function requestHeaders(from: Headers): Headers {
  const headers = new Headers()
  for (const [name, value] of from) if (!FORBIDDEN.test(name) || /^access-control-request-/i.test(name)) headers.set(name, value)
  headers.set('origin', DESKTOP_ORIGIN)
  return headers
}

/** 换成真的密钥。记号不属于这家服务，或者没有存过，就不发 */
export function swapKey(authorization: string | null, service: DesktopService, secret: (service: DesktopService) => string | null): string | null {
  if (!authorization) return null
  const [scheme, value = ''] = authorization.split(' ', 2)
  if (!DESKTOP_SERVICES.some((one) => value === keyMark(one))) return authorization
  const real = value === keyMark(service) ? secret(service) : null
  if (!real) throw new Error('keys.missing')
  return `${scheme} ${real}`
}

// 浏览器本来只让跨站的网页读到这几个，和服务器写明可以读的。代发时不能多给
const SAFE = new Set(['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma', 'accept-ranges', 'content-range', 'retry-after'])
/** 代发的回答照原来的跨站规则过滤。网页能不能读，仍由 Chromium 按 access-control-* 判断 */
export function replyHeaders(from: Headers): Headers {
  const shown = new Set((from.get('access-control-expose-headers') ?? '').split(',').map((one) => one.trim().toLowerCase()))
  const headers = new Headers()
  for (const [name, value] of from) {
    if (name === 'content-encoding' || name === 'transfer-encoding' || name === 'set-cookie') continue
    if (SAFE.has(name) || name.startsWith('access-control-') || shown.has(name)) headers.set(name, value)
  }
  // 解压以后的长度和原来的不一样
  if (from.has('content-encoding')) headers.delete('content-length')
  return headers
}
