import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { checkServer, hostOf, isChecked, readServer, sampleServer } from './connection.ts'

const HERE = 'https://books.example.com'
const SYNC = 'https://sync.example.com'
const place = (origin: string) => vi.stubGlobal('location', { origin, host: new URL(origin).host, hostname: new URL(origin).hostname })
const good = { app: 'yuibook', protocols: [2], url: SYNC, trusted: true, site: 'same-site' }
const answer = (body: unknown, init: ResponseInit = {}) => {
  const ask = vi.fn(async (_url: string, _init: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), init))
  vi.stubGlobal('fetch', ask)
  return ask
}
const check = (server = SYNC, stop = new AbortController().signal) => checkServer(server, stop)
beforeEach(() => {
  place(HERE)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('填的地址', () => {
  test('可直接填写任意合法的 HTTPS 地址，当前网站仍然是默认选项', () => {
    expect(readServer(' https://SYNC.example.com/ ')).toEqual({ server: SYNC })
    expect(readServer('https://far.example.net:8443')).toEqual({ server: 'https://far.example.net:8443' })
    for (const mine of [HERE, `${HERE}/`, 'https://Books.example.com:443']) expect(readServer(mine), mine).toEqual({ server: '' })
    for (const other of ['https://other.example', `${SYNC}:8443`, 'https://localhost:5182']) expect(readServer(other), other).toEqual({ server: other })
    expect(readServer('http://localhost:5182')).toEqual({ trouble: 'scheme' })
    expect(readServer(`${SYNC}/api`)).toEqual({ trouble: 'more' })
    expect(readServer('')).toEqual({ trouble: 'empty' })
  })
  test('在本机开发时才收本机的 http；不加密的网站自己还是默认的', () => {
    place('http://localhost:5180')
    expect(readServer('http://localhost:5190')).toEqual({ server: 'http://localhost:5190' })
    expect(readServer('http://localhost:5180')).toEqual({ server: '' })
    place('http://192.168.1.5:5180')
    expect(readServer('http://192.168.1.5:5180/')).toEqual({ server: '' })
    expect(readServer('http://localhost:5190')).toEqual({ trouble: 'scheme' })
  })
  test('名称保留端口，示例只是占位符', () => {
    expect([hostOf(''), hostOf('https://far.example.net:8443')]).toEqual(['books.example.com', 'far.example.net:8443'])
    expect(sampleServer).toBe('https://sync.example.com')
    expect(readServer(SYNC)).toEqual({ server: SYNC })
  })
})

describe('测试连接', () => {
  test('不带登录、不说是谁、不跟着跳转、不留缓存；成了才能换，只管一会儿', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
    const ask = answer(good)
    expect(isChecked(SYNC)).toBe(false)
    expect(await check()).toEqual({ trouble: null })
    expect(ask).toHaveBeenCalledExactlyOnceWith(`${SYNC}/api/server`, { method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer', cache: 'no-store', signal: expect.any(AbortSignal) })
    expect([isChecked(SYNC), isChecked('https://far.example.net:8443'), isChecked('')]).toEqual([true, false, true])
    vi.setSystemTime(1_000_000 + 61_000)
    expect(isChecked(SYNC)).toBe(false)
  })
  test('不同主域名也要核对服务器的地址和信任，未授权的服务器不能切换', async () => {
    const remote = 'https://sync.other.test:8443'
    const info = { ...good, site: 'cross-site', url: remote }
    answer({ ...info, trusted: false })
    expect(await check(remote)).toEqual({ trouble: 'untrusted' })
    expect(isChecked(remote)).toBe(false)
    const ask = answer(info)
    expect(await check(remote)).toEqual({ trouble: null })
    expect(ask).toHaveBeenCalledWith(`${remote}/api/server`, expect.objectContaining({ credentials: 'omit', redirect: 'manual' }))
    expect(isChecked(remote)).toBe(true)
  })
  test('只回答 200、只说 ok 的不算；哪里不对说得出来', async () => {
    for (const [body, trouble] of [
      [{ ok: true }, 'foreign'],
      ['<!doctype html>', 'foreign'],
      ['null', 'foreign'],
      [{ ...good, app: 'other' }, 'foreign'],
      [{ ...good, protocols: [3] }, 'version'],
      [{ app: 'yuibook', speaks: 'new' }, 'version'],
      [{ ...good, site: 'cross-site', trusted: false }, 'untrusted'],
      [{ ...good, trusted: false }, 'untrusted'],
    ] as const) {
      answer(body)
      expect((await check()).trouble, JSON.stringify(body)).toBe(trouble)
    }
    answer({ ...good, url: 'https://real.example.com' })
    expect(await check()).toEqual({ trouble: 'address', url: 'https://real.example.com' })
    answer(good, { status: 500 })
    expect(await check()).toEqual({ trouble: 'foreign' })
    // 旧的浏览器不说两边是什么关系，登录时再看
    answer({ ...good, protocols: [1, 2], site: null })
    expect(await check()).toEqual({ trouble: null })
  })
  test('要跳去别处的不跟过去', async () => {
    const ask = answer('', { status: 302, headers: { location: 'https://evil.example/steal' } })
    expect(await check()).toEqual({ trouble: 'redirect' })
    expect(ask).toHaveBeenCalledOnce()
  })
  test('没有网、连不上、一直不回答，分开说', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    expect(await check()).toEqual({ trouble: 'unreachable' })
    vi.stubGlobal('navigator', { onLine: false })
    expect(await check()).toEqual({ trouble: 'offline' })
    const limit = AbortSignal.abort(new DOMException('late', 'TimeoutError'))
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit)
    expect(await check()).toEqual({ trouble: 'timeout' })
  })
  test('改了地址以后才回来的，不算试过', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 9_000_000 })
    const reply = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', () => reply.promise)
    const stop = new AbortController()
    const late = check(SYNC, stop.signal)
    stop.abort()
    reply.resolve(new Response(JSON.stringify(good)))
    await late
    expect(isChecked(SYNC)).toBe(false)
  })
  test('这个网站自己的服务器还没有更新时，照以前的办法看', async () => {
    const ask = vi.fn(async (url: string) => (url === '/api/health' ? new Response('{"ok":true}') : new Response('{"problem":"notFound"}', { status: 404 })))
    vi.stubGlobal('fetch', ask)
    expect(await check('')).toEqual({ trouble: null })
    expect(ask.mock.calls.map(([url]) => url)).toEqual(['/api/server', '/api/health'])
    // 别处的不行：看不出是不是 YuiBook
    ask.mockClear()
    expect(await check()).toEqual({ trouble: 'foreign' })
    expect(ask).toHaveBeenCalledOnce()
    answer({ ...good, url: HERE, site: 'same-origin' })
    expect(await check('')).toEqual({ trouble: null })
  })
})
