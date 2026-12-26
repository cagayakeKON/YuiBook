import { signedIn } from '@yuibook/shared'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { keepSynced, type SyncState } from './keep.ts'
import { askServer, ServerTrouble, withRestart } from './server.ts'

const AWAY = 'https://sync.example.com'
const answer = (status: number, body: string) => {
  const ask = vi.fn(async (_path: string, _init: RequestInit) => new Response(status === 204 ? null : body, { status }))
  vi.stubGlobal('fetch', ask)
  return ask
}
const stubSpace = (account: string | null, more = {}) => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ now: '', all: [{ key: '', account, email: 'a@example.com' }], next: 1, ...more }) })
/** 像重新打开了一页：用的是哪个账号、哪一台服务器，打开时就定下来 */
async function page(account: string | null, more = {}) {
  stubSpace(account, more)
  vi.resetModules()
  const server = await import('./server.ts')
  return { ...server, why: (work: Promise<unknown>) => work.then(() => 'ok', server.troubleOf) }
}
afterEach(() => vi.unstubAllGlobals())

test('同步请求遭遇网关错误，状态照常更新且只记一次网络错误', async () => {
  diagnostics.open('network')
  answer(502, 'private gateway response')
  const failed = Promise.withResolvers<Partial<SyncState>>()
  const keeper = keepSynced(
    {
      run: async () => void (await askServer(null, 'GET', '/x')),
      waiting: async () => 2,
      held: () => 0,
      isBehind: () => false,
      onChange: () => () => undefined,
    },
    {
      set: (state) => {
        if (state.trouble) failed.resolve(state)
      },
      alone: (job) => job(),
      isVisible: () => false,
      onSignedOut: vi.fn(),
      openBell: vi.fn(),
    },
  )
  try {
    expect(await failed.promise).toMatchObject({ trouble: 'proxy' })
    expect(JSON.parse(diagnostics.export()).events).toEqual([expect.objectContaining({ area: 'network', code: 'proxy' })])
    expect(diagnostics.notices.getState()).toHaveLength(0)
  } finally {
    keeper.stop()
  }
})

test('服务端恢复只允许重置一次，第二次和其他故障均交给同步调度', async () => {
  const restart = new ServerTrouble('restart')
  const run = vi.fn(async (_again: boolean) => {
    throw restart
  })
  const reset = vi.fn(async () => {})
  await expect(withRestart(run, reset)).rejects.toBe(restart)
  expect(run.mock.calls).toEqual([[false], [true]])
  expect(reset).toHaveBeenCalledOnce()
  const offline = new ServerTrouble('offline')
  run.mockRejectedValueOnce(offline)
  await expect(withRestart(run, reset)).rejects.toBe(offline)
  expect(reset).toHaveBeenCalledOnce()
})

describe('问同步服务', () => {
  test('说明是什么设备、这一页是哪个账号；登录时不说账号', async () => {
    stubSpace('me')
    vi.resetModules()
    const { askServer, thisIs } = await import('./server.ts')
    thisIs('ipad')
    const ask = answer(200, '{"id":"me","email":"a@example.com","more":1}')
    expect(await askServer(signedIn, 'GET', '/api/account')).toEqual({ id: 'me', email: 'a@example.com' })
    await askServer(signedIn, 'POST', '/api/links/use', { code: 'x' }, { anyone: true })
    const headers = ask.mock.calls.map(([, init]) => init.headers)
    expect(headers[0]).toEqual({ 'x-yuibook-device': 'ipad', 'x-yuibook-account': 'me' })
    expect(headers[1]).toEqual({ 'x-yuibook-device': 'ipad', 'content-type': 'application/json' })
  })
  test('服务器说的原因照着说；网关和响应格式不对分开提示', async () => {
    const { askServer, why } = await page(null)
    answer(401, '{"problem":"signedOut"}')
    expect(await why(askServer(null, 'GET', '/x'))).toBe('signedOut')
    answer(502, 'Bad Gateway')
    expect(await why(askServer(null, 'GET', '/x'))).toBe('proxy')
    answer(500, '{"message":"x"}')
    expect(await why(askServer(null, 'GET', '/x'))).toBe('protocol')
    // 没有接上服务器时，有的地方不管问什么都回应用的首页
    answer(200, '<!doctype html>')
    expect(await why(askServer(signedIn, 'GET', '/x'))).toBe('protocol')
    answer(200, '{"id":1}')
    expect(await why(askServer(signedIn, 'GET', '/x'))).toBe('protocol')
  })
  test('超时和断网分开记录', async () => {
    const { askServer, why } = await page(null)
    vi.stubGlobal('fetch', () => Promise.reject(new DOMException('timeout', 'TimeoutError')))
    expect(await why(askServer(null, 'GET', '/x'))).toBe('timeout')
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    expect(await why(askServer(null, 'GET', '/x'))).toBe('offline')
  })
  test('什么都不回答的，也算做好了', async () => {
    const { askServer } = await page(null)
    answer(204, '')
    expect(await askServer(null, 'DELETE', '/x')).toBeNull()
  })
  test('默认的服务器用相对路径，请求的写法和以前一样', async () => {
    const { askServer, serverUrl } = await page('me')
    const ask = answer(204, '')
    await askServer(null, 'GET', '/api/x')
    expect(serverUrl('/api/x')).toBe('/api/x')
    expect(ask.mock.calls[0]?.[0]).toBe('/api/x')
    expect(Object.keys(ask.mock.calls[0]?.[1] ?? {}).sort()).toEqual(['headers', 'method', 'signal'])
  })
  test('另选的服务器：写全网址，带它自己的登录，不跟着跳转，不说从哪一页来', async () => {
    const { askServer, serverUrl } = await page(`${AWAY}#me`, { server: AWAY })
    const ask = answer(204, '')
    await askServer(null, 'POST', '/api/x', {})
    expect(serverUrl('/api/x')).toBe(`${AWAY}/api/x`)
    expect(ask.mock.calls[0]).toEqual([`${AWAY}/api/x`, expect.objectContaining({ mode: 'cors', credentials: 'include', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', headers: expect.objectContaining({ 'x-yuibook-account': 'me' }) })])
    // 授权的那一页只问自己的网址
    await askServer(null, 'POST', '/api/apps/answer', {}, { anyone: true, at: '' })
    expect(ask.mock.calls[1]?.[0]).toBe('/api/apps/answer')
    expect(ask.mock.calls[1]?.[1].credentials).toBeUndefined()
  })
  test('只给对应服务器和账号带上兼容会话，改密码后替换，退出后删除', async () => {
    const { askServer } = await page(`${AWAY}#me`, { server: AWAY })
    const { installSessionStore, keepSession, sessionFor, forgetSession, SESSION_HEADER } = await import('./session.ts')
    const saved = new Map<string, string>()
    installSessionStore({ read: async (s) => saved.get(s) ?? null, save: async (s, value) => void saved.set(s, value), remove: async (s) => saved.delete(s) })
    await keepSession(AWAY, 'someone', 'their-login')
    expect(await sessionFor(AWAY)).toBeNull()
    await keepSession(AWAY, 'me', 'my-login')
    expect(await sessionFor(AWAY)).toBe('my-login')
    for (const other of ['', 'http://localhost:4000', `${AWAY}:8443`, 'https://sync.other.test']) expect(await sessionFor(other)).toBeNull()
    const ask = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}, { headers: { [SESSION_HEADER]: 'new-login' } }))
    vi.stubGlobal('fetch', ask)
    await askServer(null, 'GET', '/api/account')
    expect(ask.mock.calls[0]).toEqual([`${AWAY}/api/account`, expect.objectContaining({ credentials: 'omit', headers: expect.objectContaining({ [SESSION_HEADER]: 'my-login' }) })])
    expect(await sessionFor(AWAY)).toBe('my-login')
    await askServer(null, 'POST', '/api/auth/change-password', {})
    expect(await sessionFor(AWAY)).toBe('new-login')
    await askServer(null, 'POST', '/api/apps/answer', {}, { anyone: true, at: '' })
    expect(ask.mock.calls[2]?.[1].headers).not.toHaveProperty(SESSION_HEADER)
    await forgetSession(AWAY)
    expect(await sessionFor(AWAY)).toBeNull()
    expect(saved.size).toBe(0)
  })
  test('别的标签页换了服务器：这一页不再发请求，已经发出去的，回来也不收', async () => {
    const { askServer, why } = await page('me')
    const reply = Promise.withResolvers<Response>()
    const ask = vi.fn(() => reply.promise)
    vi.stubGlobal('fetch', ask)
    const late = why(askServer(signedIn, 'GET', '/api/account'))
    stubSpace(null, { server: AWAY })
    reply.resolve(new Response('{"id":"me","email":"a@example.com"}'))
    expect(await late).toBe('moved')
    expect(await why(askServer(null, 'POST', '/api/sync/push', {}))).toBe('moved')
    expect(ask).toHaveBeenCalledOnce()
  })
  test('正要换时，手上的断开，只有最后的退出还能说；没有换成就接着用', async () => {
    const { askServer, hangUp, pickUp, why } = await page('me')
    vi.stubGlobal('fetch', (_: string, { signal }: RequestInit) => new Promise((_done, fail) => signal?.addEventListener('abort', () => fail(signal.reason))))
    const running = why(askServer(null, 'PUT', '/api/files/parts/x', {}))
    hangUp()
    expect(await running).toBe('moved')
    const ask = answer(204, '')
    expect(await why(askServer(null, 'GET', '/api/x'))).toBe('moved')
    expect(ask).not.toHaveBeenCalled()
    expect(await why(askServer(null, 'POST', '/api/auth/sign-out', {}, { last: true }))).toBe('ok')
    pickUp()
    expect(await why(askServer(null, 'GET', '/api/x'))).toBe('ok')
  })
})
