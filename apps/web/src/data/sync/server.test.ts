import { signedIn } from '@yuibook/shared'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { askServer, troubleOf } from './server.ts'

const answer = (status: number, body: string) => {
  const ask = vi.fn(async (_path: string, _init: RequestInit) => new Response(status === 204 ? null : body, { status }))
  vi.stubGlobal('fetch', ask)
  return ask
}
const stubSpace = (account: string | null) => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ now: '', all: [{ key: '', account, email: 'a@example.com' }], next: 1 }) })
const why = (work: Promise<unknown>) => work.then(() => 'ok', troubleOf)
afterEach(() => vi.unstubAllGlobals())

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
    stubSpace(null)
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
    stubSpace(null)
    vi.stubGlobal('fetch', () => Promise.reject(new DOMException('timeout', 'TimeoutError')))
    expect(await why(askServer(null, 'GET', '/x'))).toBe('timeout')
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    expect(await why(askServer(null, 'GET', '/x'))).toBe('offline')
  })
  test('什么都不回答的，也算做好了', async () => {
    stubSpace(null)
    answer(204, '')
    expect(await askServer(null, 'DELETE', '/x')).toBeNull()
  })
})
