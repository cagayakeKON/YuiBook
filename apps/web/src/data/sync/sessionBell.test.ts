import { afterEach, expect, test, vi } from 'vitest'

const REMOTE = 'https://another.test'
const session = 'signed.test'
const now = { records: 7, rows: 2, files: 4 }
const event = `data: ${JSON.stringify(now)}\n\n`
const encoder = new TextEncoder()
const storage = (server: string) => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ now: '', all: [{ key: '', account: server ? `${server}#me` : 'me', email: 'me@example.test' }], next: 1 }) })

async function open(server = REMOTE) {
  storage(server)
  vi.resetModules()
  const { openBell } = await import('./sessionBell.ts')
  const { SESSION_HEADER } = await import('./session.ts')
  const ring = vi.fn()
  const ended = Promise.withResolvers<void>()
  const end = vi.fn(ended.resolve)
  const start = () => openBell(ring, end)
  return { start, end, ring, ended: ended.promise, header: SESSION_HEADER }
}
const stream = (...chunks: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  )

// 模拟浏览器的兼容登录存储，读出时可能已经换了账号
const read = vi.hoisted(() => vi.fn<(server: string) => Promise<string | null>>())
vi.mock('./session.ts', async (load) => ({ ...(await load<typeof import('./session.ts')>()), sessionFor: read }))
afterEach(() => {
  read.mockReset()
  vi.unstubAllGlobals()
})

test('兼容登录只在请求头里，心跳、坏消息、分开的行不影响后面的通知，流结束交给同步调度重连', async () => {
  read.mockResolvedValue(session)
  const ask = vi.fn(async (_url: string, _init: RequestInit) => stream(': still here\n\ndata: x\n\ndata: {"rows":2}\n\n', event.slice(0, 9), event.slice(9), 'data: {"records":8,\r\n', 'data: "rows":1,"files":0}\r\n\r', '\n', 'data: {"records":9,'))
  vi.stubGlobal('fetch', ask)
  const bell = await open()
  bell.start()
  await bell.ended
  expect(read).toHaveBeenCalledWith(REMOTE)
  expect(ask).toHaveBeenCalledWith(
    `${REMOTE}/api/sync/stream`,
    expect.objectContaining({
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: expect.objectContaining({ [bell.header]: session }),
    }),
  )
  expect(bell.ring.mock.calls).toEqual([[now], [{ records: 8, rows: 1, files: 0 }]])
  expect(bell.end).toHaveBeenCalledOnce()
})

test.each(['关闭', '换到另一台'] as const)('等登录读出来时已经%s，不建立连接', async (how) => {
  const pending = Promise.withResolvers<string>()
  read.mockReturnValue(pending.promise)
  const ask = vi.fn()
  vi.stubGlobal('fetch', ask)
  const bell = await open()
  const close = bell.start()
  if (how === '关闭') close()
  else storage('https://elsewhere.test')
  pending.resolve(session)
  await pending.promise
  expect(ask).not.toHaveBeenCalled()
  expect(bell.end).not.toHaveBeenCalled()
})

test('切到后台，立即取消进行中的请求，不再叫同步调度重连', async () => {
  read.mockResolvedValue(session)
  const started = Promise.withResolvers<AbortSignal>()
  const failed = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    started.resolve(init.signal as AbortSignal)
    return failed.promise
  })
  const bell = await open()
  const close = bell.start()
  const signal = await started.promise
  close()
  expect(signal.aborted).toBe(true)
  failed.reject(new DOMException('', 'AbortError'))
  await failed.promise.catch(() => undefined)
  expect(bell.end).not.toHaveBeenCalled()
})

test('读取登录失败、服务器拒绝、响应格式不对或断网都停止本次订阅', async () => {
  read.mockRejectedValueOnce(new Error('storage')).mockResolvedValue(session)
  const ask = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(event))
    .mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch', ask)
  for (let i = 0; i < 4; i++) {
    const bell = await open()
    bell.start()
    await bell.ended
    expect(bell.ring).not.toHaveBeenCalled()
    expect(bell.end).toHaveBeenCalledOnce()
  }
  expect(ask).toHaveBeenCalledTimes(3)
})

test.each(['', REMOTE])('Cookie 登录使用原生 EventSource，关闭时不再回调（%s）', async (server) => {
  read.mockResolvedValue(null)
  const source = { close: vi.fn(), onmessage: vi.fn(), onerror: vi.fn(), readyState: 2 }
  const connect = vi.fn(function makeSource() {
    return source
  })
  vi.stubGlobal('EventSource', Object.assign(connect, { CLOSED: 2 }))
  const bell = await open(server)
  const close = bell.start()
  await Promise.resolve()
  expect(connect).toHaveBeenCalledWith(`${server}/api/sync/stream`, { withCredentials: !!server })
  expect(read).toHaveBeenCalledTimes(server ? 1 : 0)
  source.onmessage({ data: JSON.stringify(now) })
  close()
  source.onerror()
  expect(source.close).toHaveBeenCalledOnce()
  expect(bell.ring).toHaveBeenCalledWith(now)
  expect(bell.end).not.toHaveBeenCalled()
})
