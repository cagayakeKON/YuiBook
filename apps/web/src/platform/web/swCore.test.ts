import { describe, expect, test, vi } from 'vitest'
import {
  activateCaches,
  attachServiceWorker,
  audioResponse,
  coordinateWindows,
  coreCacheName,
  dictCacheName,
  isBypassedPath,
  isCacheableResponse,
  isKnownAppRoute,
  obsoleteStaticCaches,
  precacheCore,
  repairCoreCache,
  runtimeCacheName,
  type SwExtendableEvent,
  type SwFetchEvent,
  type SwManifest,
  type SwMessageEvent,
  type SwScope,
  type SwStatusReply,
  verifyCoreCache,
} from './swCore.ts'

const ORIGIN = 'https://books.example.org'

const MANIFEST: SwManifest = {
  version: 'v1',
  dictVersion: '7.4.2',
  core: ['/index.html', '/manifest.webmanifest', '/assets/index-1.js', '/words/ja.bin'],
  onDemand: ['/assets/font-1.woff2', '/assets/book-worker-1.js', '/assets/lindera-1.wasm'],
  dictionary: ['/dict/ipadic-7.4.2.zip'],
}

function keyOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(raw, ORIGIN).pathname
}

function createMemoryCaches(options: { quotaFailCache?: string; quotaFailUrl?: string } = {}) {
  const stores = new Map<string, Map<string, Response>>()
  const caches = {
    async open(name: string) {
      let bucket = stores.get(name)
      if (!bucket) {
        bucket = new Map()
        stores.set(name, bucket)
      }
      return {
        async match(request: RequestInfo | URL) {
          return bucket.get(keyOf(request))?.clone()
        },
        async put(request: RequestInfo | URL, response: Response) {
          const path = keyOf(request)
          if (options.quotaFailCache === name || options.quotaFailUrl === path) {
            throw new DOMException('Quota exceeded', 'QuotaExceededError')
          }
          bucket.set(path, response.clone())
        },
        async delete(request: RequestInfo | URL) {
          return bucket.delete(keyOf(request))
        },
        async keys() {
          return [...bucket.keys()].map((path) => new Request(`${ORIGIN}${path}`))
        },
      } as unknown as Cache
    },
    async keys() {
      return [...stores.keys()]
    },
    async delete(name: string) {
      return stores.delete(name)
    },
    async has(name: string) {
      return stores.has(name)
    },
    async match(request: RequestInfo | URL) {
      for (const bucket of stores.values()) {
        const hit = bucket.get(keyOf(request))
        if (hit) return hit.clone()
      }
      return undefined
    },
  } as unknown as CacheStorage
  return { caches, stores }
}

function createHarness(manifest: SwManifest, fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, cacheOptions?: { quotaFailCache?: string; quotaFailUrl?: string }) {
  const { caches, stores } = createMemoryCaches(cacheOptions)
  const claim = vi.fn(async () => undefined)
  const handlers: {
    install?: (event: SwExtendableEvent) => void
    activate?: (event: SwExtendableEvent) => void
    fetch?: (event: SwFetchEvent) => void
    message?: (event: SwMessageEvent) => void
  } = {}
  const addEventListener = ((type: keyof typeof handlers, listener: unknown) => {
    ;(handlers as Record<string, unknown>)[type] = listener
  }) as SwScope['addEventListener']
  const scope: SwScope = {
    location: { origin: ORIGIN },
    caches,
    clients: { claim },
    fetch: vi.fn(fetchImpl),
    addEventListener,
  }
  attachServiceWorker(scope, manifest)
  const runInstall = async () => {
    let pending: Promise<unknown> | undefined
    handlers.install?.({ waitUntil: (p) => (pending = p) })
    await pending
  }
  const runActivate = async () => {
    let pending: Promise<unknown> | undefined
    handlers.activate?.({ waitUntil: (p) => (pending = p) })
    await pending
  }
  const runFetch = async (request: Request): Promise<{ handled: boolean; response?: Response }> => {
    let responded: Promise<Response> | Response | undefined
    handlers.fetch?.({ request, respondWith: (value) => (responded = value) })
    if (!responded) return { handled: false }
    return { handled: true, response: await responded }
  }
  const sendMessage = async (data: unknown): Promise<SwStatusReply | undefined> => {
    let reply: SwStatusReply | undefined
    let pending: Promise<unknown> | undefined
    const port = { postMessage: (value: SwStatusReply) => (reply = value) } as unknown as MessagePort
    handlers.message?.({ data, ports: [port], waitUntil: (p) => (pending = p) })
    await pending
    return reply
  }
  return { caches, stores, claim, scope, runInstall, runActivate, runFetch, sendMessage }
}

const okResponse = (body: string, headers: Record<string, string> = {}) => new Response(body, { status: 200, headers })
test('本机录音支持试读、尾部索引和跳转，不能写入静态缓存', async () => {
  const file = new Blob(['0123456789'], { type: 'audio/mp4' })
  for (const [range, content, result] of [
    [null, '0123456789', null],
    ['bytes=0-1', '01', 'bytes 0-1/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=5-', '56789', 'bytes 5-9/10'],
    ['bytes=8-20', '89', 'bytes 8-9/10'],
  ] as const) {
    const res = audioResponse(file, range)
    expect(res.status).toBe(range ? 206 : 200)
    expect(res.headers.get('content-type')).toBe('audio/mp4')
    expect(res.headers.get('content-range')).toBe(result)
    expect(res.headers.get('content-length')).toBe(String(content.length))
    expect(isCacheableResponse(res)).toBe(false)
    expect(await res.text()).toBe(content)
  }
  for (const range of ['bytes=10-', 'bytes=9-3', 'bytes=-0', 'bytes=0-2,5-8']) {
    const res = audioResponse(file, range)
    expect(res.status).toBe(416)
    expect(res.headers.get('content-range')).toBe('bytes */10')
  }
})

test('本机录音地址不转发网络，也不接受页面导航或没有窗口的请求', async () => {
  const sw = createHarness(MANIFEST, async () => okResponse('unexpected'))
  const request = new Request(`${ORIGIN}/__yuibook_audio/token`)
  expect((await sw.runFetch(request)).response?.status).toBe(404)
  Object.defineProperty(request, 'destination', { value: 'audio' })
  expect((await sw.runFetch(request)).response?.status).toBe(404)
  expect(sw.scope.fetch).not.toHaveBeenCalled()
  expect(sw.stores.size).toBe(0)
})
test('未确认或摘要不符的候选版不能安装，也不会删除当前版', async () => {
  const h = createHarness({ ...MANIFEST, confirmed: true }, async (input) => okResponse(keyOf(input) === '/yuibook-update.json' ? JSON.stringify({ webVersion: '1', webBuildId: 'v1', entry: '/assets/index-1.js', entrySha256: 'bad', swSha256: 'bad' }) : 'body'))
  await h.caches.open(coreCacheName('old'))
  await expect(h.runInstall()).rejects.toThrow('release.integrity')
  expect(await h.caches.keys()).toEqual([coreCacheName('old')])
  expect(isBypassedPath('/yuibook-update.json')).toBe(true)
})
test.each(['blocked', 'new', 'changed', 'ok'])('只允许所有窗口确认后激活 %s', async (scenario) => {
  const { scope } = createHarness(MANIFEST, async () => okResponse(''))
  const skip = vi.fn(async () => {})
  scope.skipWaiting = skip
  const sent: string[] = []
  const client = (id: string, path = '/') => ({
    id,
    url: ORIGIN + path,
    postMessage(data: unknown, ports?: Transferable[]) {
      const { type, token } = data as { type: string; token: string }
      sent.push(id + type)
      const port = ports?.[0] as MessagePort | undefined
      port?.postMessage({ ok: scenario !== 'blocked' || id !== '2', token })
      port?.close()
    },
  })
  const list = [client('1'), client('2', '/read/test'), client('3', '/account.html')]
  scope.clients.matchAll = async () => [...list]
  const ok = await coordinateWindows(scope, MANIFEST, '1', 'switch', async () => {
    if (scenario === 'new') list.push(client('4'))
    if (scenario === 'changed') throw new Error('changed')
  })
  expect(ok).toBe(scenario === 'ok')
  expect(skip).toHaveBeenCalledTimes(ok ? 1 : 0)
  expect(sent).not.toContain('3yuibook-save')
  expect(sent).toContain(ok ? '2yuibook-commit' : '2yuibook-cancel')
})

describe('路由与缓存排除规则', () => {
  test('只允许已知应用页面导航回退，绕过授权页、接口、MCP、发现地址、邀请链接、缺失文件和未知路径', () => {
    for (const route of ['/', '/index.html', '/favorites', '/lookup', '/settings', '/read/yume', '/read/b1234abcd-2']) {
      expect(isKnownAppRoute(route), route).toBe(true)
    }
    for (const bypassed of ['/account.html', '/api', '/api/sync/pull', '/mcp', '/mcp/tools', '/.well-known/oauth-protected-resource/mcp', '/link', '/link/abc', '/sw.js']) {
      expect(isBypassedPath(bypassed), bypassed).toBe(true)
      expect(isKnownAppRoute(bypassed), bypassed).toBe(false)
    }
    for (const unknown of ['/unknown', '/admin', '/read', '/read/a/b', '/read/missing.js', '/assets/missing.js']) {
      expect(isKnownAppRoute(unknown), unknown).toBe(false)
    }
  })

  test('拒绝缓存带 private、no-store、Set-Cookie 或非 200 的响应', () => {
    expect(isCacheableResponse(okResponse('ok'))).toBe(true)
    expect(isCacheableResponse(okResponse('no', { 'cache-control': 'no-store' }))).toBe(false)
    expect(isCacheableResponse(okResponse('no', { 'cache-control': 'private, max-age=60' }))).toBe(false)
    expect(isCacheableResponse(okResponse('no', { 'set-cookie': 'sid=1' }))).toBe(false)
    expect(isCacheableResponse(new Response('missing', { status: 404 }))).toBe(false)
  })
})

describe('离线安装、按需缓存、空间不足与版本更新', () => {
  test('首次安装预缓存核心资源并在激活时校验完整，断网可从已知路由冷启动', async () => {
    const net = vi.fn(async (input: RequestInfo | URL) => okResponse(`body:${keyOf(input)}`))
    const sw = createHarness(MANIFEST, net)

    await sw.runInstall()
    await sw.runActivate()
    expect(sw.claim).toHaveBeenCalledTimes(1)
    expect(await sw.sendMessage({ type: 'yuibook-sw-status' })).toEqual({ ok: true, version: 'v1', coreCount: 4, cachedCount: 4 })

    // 断网后仍能打开已知页面和核心脚本，且不返回未登记的未知路径或授权页。
    net.mockRejectedValue(new Error('offline'))
    for (const path of ['/', '/favorites', '/lookup', '/settings', '/read/yume', '/?pseudo']) {
      const nav = new Request(`${ORIGIN}${path}`)
      Object.defineProperty(nav, 'mode', { value: 'navigate' })
      const result = await sw.runFetch(nav)
      expect(result.handled, path).toBe(true)
      expect(await result.response?.text()).toBe('body:/index.html')
    }

    const core = await sw.runFetch(new Request(`${ORIGIN}/words/ja.bin`))
    expect(core.handled).toBe(true)
    expect(await core.response?.text()).toBe('body:/words/ja.bin')

    for (const path of ['/account.html', '/link', '/unknown', '/api/account', '/mcp', '/.well-known/openid-configuration', '/assets/missing-999.js']) {
      const req = new Request(`${ORIGIN}${path}`)
      Object.defineProperty(req, 'mode', { value: 'navigate' })
      expect((await sw.runFetch(req)).handled, path).toBe(false)
    }

    // 第三方请求、带凭证请求和 POST 请求永不进入缓存。
    expect((await sw.runFetch(new Request('https://openrouter.ai/api/v1/models'))).handled).toBe(false)
    expect((await sw.runFetch(new Request(`${ORIGIN}/words/ja.bin`, { headers: { Authorization: 'Bearer secret' } }))).handled).toBe(false)
    expect((await sw.runFetch(new Request(`${ORIGIN}/words/ja.bin`, { method: 'POST' }))).handled).toBe(false)
  })

  test('字体、Worker、WASM 与日语词典按需缓存且与版本匹配，断网可复用', async () => {
    const net = vi.fn(async (input: RequestInfo | URL) => okResponse(`net:${keyOf(input)}`))
    const sw = createHarness(MANIFEST, net)
    await sw.runInstall()
    await sw.runActivate()

    for (const path of ['/assets/font-1.woff2', '/assets/book-worker-1.js', '/assets/lindera-1.wasm', '/dict/ipadic-7.4.2.zip']) {
      const first = await sw.runFetch(new Request(`${ORIGIN}${path}`))
      expect(first.handled).toBe(true)
      expect(await first.response?.text()).toBe(`net:${path}`)
    }
    expect(sw.stores.get(runtimeCacheName('v1'))?.size).toBe(3)
    expect(sw.stores.get(dictCacheName('7.4.2'))?.size).toBe(1)

    // 断网后直接复用已按需缓存的资源。
    net.mockRejectedValue(new Error('offline'))
    const cachedDict = await sw.runFetch(new Request(`${ORIGIN}/dict/ipadic-7.4.2.zip`))
    expect(await cachedDict.response?.text()).toBe('net:/dict/ipadic-7.4.2.zip')
    const cachedWasm = await sw.runFetch(new Request(`${ORIGIN}/assets/lindera-1.wasm`))
    expect(await cachedWasm.response?.text()).toBe('net:/assets/lindera-1.wasm')
  })

  test('空间不足时安装失败会清理不完整新缓存并保留旧版本；按需写入空间不足仍返回在线响应', async () => {
    const { caches, stores } = createMemoryCaches({ quotaFailCache: coreCacheName('v2') })
    const oldCore = await caches.open(coreCacheName('v1'))
    await oldCore.put('/index.html', okResponse('old-html'))

    const manifestV2: SwManifest = { ...MANIFEST, version: 'v2' }
    await expect(precacheCore({ caches, fetch: async () => okResponse('new') }, manifestV2)).rejects.toThrow('Quota exceeded')
    expect(stores.has(coreCacheName('v2'))).toBe(false)
    expect(stores.has(coreCacheName('v1'))).toBe(true)

    // 按需缓存单个字体配额不足时不阻断在线读取。
    const sw = createHarness(MANIFEST, async (input) => okResponse(`live:${keyOf(input)}`), { quotaFailUrl: '/assets/font-1.woff2' })
    await sw.runInstall()
    const res = await sw.runFetch(new Request(`${ORIGIN}/assets/font-1.woff2`))
    expect(res.handled).toBe(true)
    expect(await res.response?.text()).toBe('live:/assets/font-1.woff2')
    expect(sw.stores.get(runtimeCacheName('v1'))?.has('/assets/font-1.woff2')).toBeFalsy()
  })

  test('升级激活时只清理 YuiBook 已淘汰的静态缓存，保留同版词典和非本应用缓存，且不抢占旧窗口', async () => {
    const { caches, stores } = createMemoryCaches()
    const claim = vi.fn(async () => undefined)
    for (const name of [coreCacheName('v1'), runtimeCacheName('v1'), coreCacheName('v2'), runtimeCacheName('v2'), dictCacheName('7.4.2'), dictCacheName('7.0.0'), 'unrelated-cache']) {
      await caches.open(name)
    }

    const v2: SwManifest = { ...MANIFEST, version: 'v2', dictVersion: '7.4.2' }
    expect(obsoleteStaticCaches([...stores.keys()], v2).sort()).toEqual([coreCacheName('v1'), dictCacheName('7.0.0'), runtimeCacheName('v1')].sort())

    await activateCaches({ caches, clients: { claim } }, v2)
    expect(claim).not.toHaveBeenCalled()
    expect([...stores.keys()].sort()).toEqual([coreCacheName('v2'), dictCacheName('7.4.2'), runtimeCacheName('v2'), 'unrelated-cache'].sort())
  })

  test('核心缓存缺项时校验返回不可用，修复后恢复可用', async () => {
    const { caches, stores } = createMemoryCaches()
    const fetch = vi.fn(async (input: RequestInfo | URL) => okResponse(`ok:${keyOf(input)}`))
    await precacheCore({ caches, fetch }, MANIFEST)
    stores.get(coreCacheName('v1'))?.delete('/words/ja.bin')

    expect(await verifyCoreCache(caches, MANIFEST)).toEqual({ ok: false, version: 'v1', coreCount: 4, cachedCount: 3 })
    expect(await repairCoreCache({ caches, fetch }, MANIFEST)).toEqual({ ok: true, version: 'v1', coreCount: 4, cachedCount: 4 })
  })
})
