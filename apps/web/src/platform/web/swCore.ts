export interface SwManifest {
  version: string
  dictVersion: string
  core: readonly string[]
  onDemand: readonly string[]
  dictionary: readonly string[]
}

export interface SwStatusReply {
  ok: boolean
  version: string
  coreCount: number
  cachedCount: number
}

export interface SwExtendableEvent {
  waitUntil(promise: Promise<unknown>): void
}

export interface SwFetchEvent {
  readonly request: Request
  respondWith(response: Promise<Response> | Response): void
}

export interface SwMessageEvent {
  readonly data: unknown
  readonly ports: readonly MessagePort[]
  waitUntil?(promise: Promise<unknown>): void
}

export interface SwClients {
  claim(): Promise<void>
}

export interface SwScope {
  readonly location: { readonly origin: string }
  readonly caches: CacheStorage
  readonly clients: SwClients
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  addEventListener(type: 'install', listener: (event: SwExtendableEvent) => void): void
  addEventListener(type: 'activate', listener: (event: SwExtendableEvent) => void): void
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void
}

export const STATIC_CACHE_PREFIX = 'yuibook-static-'
export const CORE_CACHE_PREFIX = `${STATIC_CACHE_PREFIX}core-`
export const RUNTIME_CACHE_PREFIX = `${STATIC_CACHE_PREFIX}runtime-`
export const DICT_CACHE_PREFIX = `${STATIC_CACHE_PREFIX}dict-`

export const coreCacheName = (version: string): string => `${CORE_CACHE_PREFIX}${version}`
export const runtimeCacheName = (version: string): string => `${RUNTIME_CACHE_PREFIX}${version}`
export const dictCacheName = (dictVersion: string): string => `${DICT_CACHE_PREFIX}${dictVersion}`

const KNOWN_EXACT_ROUTES = new Set(['/', '/index.html', '/favorites', '/lookup', '/settings'])
const READ_ROUTE = /^\/read\/[^/]+$/
const FILE_EXTENSION = /\.[a-z0-9]{1,8}$/i
const BYPASSED_PREFIXES = ['/api', '/mcp', '/.well-known', '/link'] as const

/** 授权页、接口、MCP、发现地址、邀请链接和 SW 本身一律绕过缓存 */
export function isBypassedPath(pathname: string): boolean {
  if (pathname === '/account.html' || pathname === '/sw.js') return true
  for (const prefix of BYPASSED_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return true
  }
  return false
}

/** 只有应用已知的阅读页面导航才回退到离线入口，缺失文件和未知路径不回退 */
export function isKnownAppRoute(pathname: string): boolean {
  if (isBypassedPath(pathname)) return false
  if (KNOWN_EXACT_ROUTES.has(pathname)) return true
  return READ_ROUTE.test(pathname) && !FILE_EXTENSION.test(pathname)
}

export function isPrivateRequest(request: Request): boolean {
  return request.headers.has('authorization') || request.headers.has('range')
}

export function isCacheableResponse(response: Response): boolean {
  if (!response.ok || response.status !== 200) return false
  if (response.type !== 'basic' && response.type !== 'default') return false
  const cacheControl = response.headers.get('cache-control') ?? ''
  if (/\b(no-store|private)\b/i.test(cacheControl)) return false
  if (response.headers.has('set-cookie')) return false
  return true
}

export function obsoleteStaticCaches(names: readonly string[], manifest: Pick<SwManifest, 'version' | 'dictVersion'>): string[] {
  const keep = new Set([coreCacheName(manifest.version), runtimeCacheName(manifest.version), dictCacheName(manifest.dictVersion)])
  return names.filter((name) => name.startsWith(STATIC_CACHE_PREFIX) && !keep.has(name))
}

const PRECACHE_BATCH = 4

export async function precacheCore(scope: Pick<SwScope, 'caches' | 'fetch'>, manifest: SwManifest): Promise<void> {
  const cacheName = coreCacheName(manifest.version)
  const cache = await scope.caches.open(cacheName)
  const urls = [...new Set(manifest.core)]
  try {
    for (let i = 0; i < urls.length; i += PRECACHE_BATCH) {
      const slice = urls.slice(i, i + PRECACHE_BATCH)
      await Promise.all(
        slice.map(async (url) => {
          const response = await scope.fetch(url, { cache: 'reload', credentials: 'same-origin' })
          if (!isCacheableResponse(response)) throw new Error(`precache.uncacheable:${url}`)
          await cache.put(url, response)
        }),
      )
    }
  } catch (error) {
    // 准备失败或空间不足时撤回不完整的新缓存，保留已有的旧版本。
    await scope.caches.delete(cacheName).catch(() => false)
    throw error
  }
}

export async function verifyCoreCache(caches: CacheStorage, manifest: SwManifest): Promise<SwStatusReply> {
  const cacheName = coreCacheName(manifest.version)
  const urls = [...new Set(manifest.core)]
  try {
    const names = await caches.keys()
    if (!names.includes(cacheName)) return { ok: false, version: manifest.version, coreCount: urls.length, cachedCount: 0 }
    const cache = await caches.open(cacheName)
    let cachedCount = 0
    for (const url of urls) {
      const hit = await cache.match(url)
      if (hit) cachedCount++
    }
    return { ok: urls.length > 0 && cachedCount === urls.length, version: manifest.version, coreCount: urls.length, cachedCount }
  } catch {
    return { ok: false, version: manifest.version, coreCount: urls.length, cachedCount: 0 }
  }
}

export async function repairCoreCache(scope: Pick<SwScope, 'caches' | 'fetch'>, manifest: SwManifest): Promise<SwStatusReply> {
  const cacheName = coreCacheName(manifest.version)
  const urls = [...new Set(manifest.core)]
  try {
    const cache = await scope.caches.open(cacheName)
    for (let i = 0; i < urls.length; i += PRECACHE_BATCH) {
      const slice = urls.slice(i, i + PRECACHE_BATCH)
      await Promise.all(
        slice.map(async (url) => {
          if (await cache.match(url)) return
          const response = await scope.fetch(url, { cache: 'reload', credentials: 'same-origin' })
          if (!isCacheableResponse(response)) throw new Error(`repair.uncacheable:${url}`)
          await cache.put(url, response)
        }),
      )
    }
  } catch {
    // 补全失败不清空原有缓存，交由校验返回实际可用状态。
  }
  return verifyCoreCache(scope.caches, manifest)
}

export async function activateCaches(scope: Pick<SwScope, 'caches' | 'clients'>, manifest: SwManifest): Promise<void> {
  const names = await scope.caches.keys()
  const hadPreviousCore = names.some((name) => name.startsWith(CORE_CACHE_PREFIX) && name !== coreCacheName(manifest.version))
  const stale = obsoleteStaticCaches(names, manifest)
  await Promise.all(stale.map((name) => scope.caches.delete(name)))
  // 首次安装时接管当前页面以便立刻校验离线状态；版本升级时绝不抢占旧窗口。
  if (!hadPreviousCore) await scope.clients.claim()
}

async function cacheFirst(scope: Pick<SwScope, 'caches' | 'fetch'>, cacheName: string, cacheKey: string, request: RequestInfo | URL): Promise<Response> {
  const cache = await scope.caches.open(cacheName)
  const cached = await cache.match(cacheKey)
  if (cached) return cached
  const response = await scope.fetch(request)
  if (isCacheableResponse(response)) {
    try {
      await cache.put(cacheKey, response.clone())
    } catch {
      // 空间不足时保留在线访问，不清理书籍、密钥或已有核心缓存。
    }
  }
  return response
}

export function attachServiceWorker(scope: SwScope, manifest: SwManifest): void {
  const coreSet = new Set(manifest.core)
  const onDemandSet = new Set(manifest.onDemand)
  const dictSet = new Set(manifest.dictionary)
  const coreName = coreCacheName(manifest.version)
  const runtimeName = runtimeCacheName(manifest.version)
  const dictName = dictCacheName(manifest.dictVersion)

  scope.addEventListener('install', (event) => {
    // 不调用 skipWaiting，静默准备新版本，待旧窗口全部关闭后的下次打开生效。
    event.waitUntil(precacheCore(scope, manifest))
  })

  scope.addEventListener('activate', (event) => {
    event.waitUntil(activateCaches(scope, manifest))
  })

  scope.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.method !== 'GET') return
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return
    }
    if (url.origin !== scope.location.origin) return
    const { pathname } = url
    if (isBypassedPath(pathname) || isPrivateRequest(request)) return

    if (request.mode === 'navigate') {
      if (!isKnownAppRoute(pathname)) return
      event.respondWith(
        (async () => {
          const cache = await scope.caches.open(coreName)
          const cached = await cache.match('/index.html')
          if (cached) return cached
          return scope.fetch('/index.html', { credentials: 'same-origin' })
        })(),
      )
      return
    }

    if (coreSet.has(pathname)) {
      event.respondWith(cacheFirst(scope, coreName, pathname, request))
      return
    }
    if (onDemandSet.has(pathname)) {
      event.respondWith(cacheFirst(scope, runtimeName, pathname, request))
      return
    }
    if (dictSet.has(pathname)) {
      event.respondWith(cacheFirst(scope, dictName, pathname, request))
    }
  })

  scope.addEventListener('message', (event) => {
    const port = event.ports[0]
    if (!port || !event.data || typeof event.data !== 'object') return
    const type = (event.data as { type?: unknown }).type
    if (type !== 'yuibook-sw-status' && type !== 'yuibook-sw-repair') return
    const work = (type === 'yuibook-sw-repair' ? repairCoreCache(scope, manifest) : verifyCoreCache(scope.caches, manifest)).then((reply) => port.postMessage(reply))
    event.waitUntil?.(work)
  })
}
