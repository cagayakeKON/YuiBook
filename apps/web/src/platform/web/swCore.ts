export interface SwManifest {
  confirmed?: boolean
  version: string
  dictVersion: string
  core: readonly string[]
  onDemand: readonly string[]
  dictionary: readonly string[]
}

export interface SwStatusReply {
  display?: string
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
  readonly clientId?: string
  respondWith(response: Promise<Response> | Response): void
}

export interface SwMessageEvent {
  readonly source?: { id?: string }
  readonly data: unknown
  readonly ports: readonly MessagePort[]
  waitUntil?(promise: Promise<unknown>): void
}

export interface SwClients {
  get?(id: string): Promise<SwWindow | undefined>
  matchAll?(options: { type: 'window'; includeUncontrolled: boolean }): Promise<SwWindow[]>
  claim(): Promise<void>
}

export interface SwScope {
  skipWaiting?(): Promise<void>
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
  if (pathname === '/account.html' || pathname === '/sw.js' || pathname === '/yuibook-update.json') return true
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

export interface WebRelease {
  webBuildId: string
  webVersion: string
  entry: string
  entrySha256: string
  swSha256: string
  notes?: Record<string, string>
}

interface SwWindow {
  id: string
  url: string
  postMessage(data: unknown, ports?: Transferable[]): void
}

async function sha256(response: Response | undefined) {
  if (!response?.ok) throw new Error('release.missing')
  const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function verifiedRelease(scope: SwScope, manifest: SwManifest) {
  const fresh = (url: string) => scope.fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) })
  const meta: WebRelease = await (await fresh('/yuibook-update.json')).json()
  if (meta.webBuildId !== manifest.version || !meta.webVersion || !manifest.core.includes(meta.entry)) throw new Error('release.unconfirmed')
  const cache = await scope.caches.open(coreCacheName(manifest.version))
  const [entry, script, html] = await Promise.all([cache.match(meta.entry).then(sha256), fresh('/sw.js').then(sha256), cache.match('/index.html')])
  if (entry !== meta.entrySha256 || script !== meta.swSha256 || !(await html?.text())?.includes('src="' + meta.entry + '"')) throw new Error('release.integrity')
  return meta
}

const displayPath = '/__yuibook_web_version__'
async function installRelease(scope: SwScope, manifest: SwManifest) {
  await precacheCore(scope, manifest)
  if (!manifest.confirmed) return
  const name = coreCacheName(manifest.version)
  try {
    const meta = await verifiedRelease(scope, manifest)
    await (await scope.caches.open(name)).put(displayPath, new Response(meta.webVersion))
  } catch (error) {
    await scope.caches.delete(name)
    throw error
  }
}

function requestSave(client: SwWindow, token: string, version: string) {
  return new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      port1.close()
      resolve(ok)
    }
    const timer = setTimeout(() => finish(false), 45000)
    port1.onmessage = ({ data }) => finish(data?.token === token && data?.ok === true)
    try {
      client.postMessage({ type: 'yuibook-save', token, version }, [port2])
    } catch {
      finish(false)
    }
  })
}

export async function coordinateWindows(scope: SwScope, manifest: SwManifest, owner: string, token: string, check: () => Promise<void>) {
  const list = async () => ((await scope.clients.matchAll?.({ type: 'window', includeUncontrolled: true })) ?? []).filter((c) => isKnownAppRoute(new URL(c.url).pathname))
  const participants = await list()
  if (!participants.some((c) => c.id === owner) || !scope.skipWaiting) return false
  const send = (type: string) => {
    for (const c of participants) {
      try {
        c.postMessage({ type, token, version: manifest.version })
      } catch {
        /* 窗口已关闭 */
      }
    }
  }
  try {
    const ready = await Promise.all(participants.map((c) => requestSave(c, token, manifest.version)))
    if (!ready.every(Boolean)) throw new Error('release.busy')
    await check()
    const current = await list()
    if (current.length !== participants.length || current.some((c) => !participants.some((p) => p.id === c.id))) throw new Error('release.windows')
    send('yuibook-commit')
    await scope.skipWaiting()
    return true
  } catch {
    send('yuibook-cancel')
    return false
  }
}

/** 只向发起播放的窗口借用当前录音。地址不含书号和文件名，Worker 重启后也不用恢复映射。 */
async function localAudio(scope: SwScope, event: SwFetchEvent, path: string): Promise<Response> {
  const client = event.clientId && (await scope.clients.get?.(event.clientId))
  if (!client) return new Response(null, { status: 404 })
  const file = await new Promise<Blob | null>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const finish = (data: unknown) => {
      clearTimeout(timer)
      port1.close()
      resolve(data instanceof Blob ? data : null)
    }
    const timer = setTimeout(() => finish(null), 3000)
    port1.onmessage = ({ data }) => finish(data)
    port1.onmessageerror = () => finish(null)
    try {
      client.postMessage({ type: 'yuibook-audio', path }, [port2])
    } catch {
      finish(null)
    }
  })
  if (!file) return new Response(null, { status: 404 })
  return audioResponse(file, event.request.headers.get('range'))
}

export function audioResponse(file: Blob, range: string | null) {
  const { size, type } = file
  const [, a, b] = /^bytes=(\d*)-(\d*)$/i.exec(range ?? '') ?? []
  const from = a ? Number(a) : b ? Math.max(0, size - Number(b)) : 0
  const to = a && b ? Math.min(size, Number(b) + 1) : size
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes', 'Content-Type': type.startsWith('audio/') ? type : 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' })
  if (range !== null) {
    if ((!a && !b) || from >= to) {
      headers.set('Content-Range', `bytes */${size}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set('Content-Range', `bytes ${from}-${to - 1}/${size}`)
  }
  headers.set('Content-Length', String(to - from))
  return new Response(file.slice(from, to).stream(), { status: range === null ? 200 : 206, headers })
}

export function attachServiceWorker(scope: SwScope, manifest: SwManifest): void {
  let switching: Promise<boolean> | undefined
  let previous: { windows: Set<string>; caches: string[] } | undefined
  const check = async () => {
    if (!(await verifyCoreCache(scope.caches, manifest)).ok) throw new Error('release.incomplete')
    return verifiedRelease(scope, manifest)
  }
  const coreSet = new Set(manifest.core)
  const onDemandSet = new Set(manifest.onDemand)
  const dictSet = new Set(manifest.dictionary)
  const coreName = coreCacheName(manifest.version)
  const runtimeName = runtimeCacheName(manifest.version)
  const dictName = dictCacheName(manifest.dictVersion)

  scope.addEventListener('install', (event) => {
    event.waitUntil(installRelease(scope, manifest))
  })

  scope.addEventListener('activate', (event) => {
    // 主动切换时保留旧页缓存，直到旧窗口完成重新加载。
    event.waitUntil(
      (async () => {
        const windows = await scope.clients.matchAll?.({ type: 'window', includeUncontrolled: false })
        if (windows?.length && (await scope.caches.keys()).some((n) => n.startsWith(CORE_CACHE_PREFIX) && n !== coreName)) {
          previous = { windows: new Set(windows.map((w) => w.id)), caches: obsoleteStaticCaches(await scope.caches.keys(), manifest) }
          return
        }
        await activateCaches(scope, manifest)
      })(),
    )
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
    if (pathname.startsWith('/__yuibook_audio/')) {
      event.respondWith(request.destination === 'audio' ? localAudio(scope, event, pathname) : new Response(null, { status: 404 }))
      return
    }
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
    if (type === 'yuibook-release') {
      event.waitUntil?.(
        check().then(
          (meta) => port.postMessage(meta),
          () => port.postMessage(null),
        ),
      )
      return
    }
    if (type === 'yuibook-switch') {
      const { token, version } = event.data as { token: string; version: string }
      if (!event.source?.id || version !== manifest.version || typeof token !== 'string' || !token || !manifest.confirmed) {
        port.postMessage(false)
        return
      }
      switching ??= coordinateWindows(scope, manifest, event.source.id, token, async () => {
        await check()
      }).finally(() => {
        switching = undefined
      })
      event.waitUntil?.(switching.then((ok) => port.postMessage(ok)))
      return
    }
    if (type !== 'yuibook-sw-status' && type !== 'yuibook-sw-repair') return
    const work = (type === 'yuibook-sw-repair' ? repairCoreCache(scope, manifest) : verifyCoreCache(scope.caches, manifest)).then(async (reply) => {
      if (manifest.confirmed && reply.ok) reply.display = await (await (await scope.caches.open(coreName)).match(displayPath))?.text()
      port.postMessage(reply)
      if (previous && scope.clients.matchAll) {
        const prior = previous
        const live = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true })
        if (!live.some((c) => prior.windows.has(c.id))) {
          previous = undefined
          await Promise.all(prior.caches.map((name) => scope.caches.delete(name)))
        }
      }
    })
    event.waitUntil?.(work)
  })
}
