import { afterEach, expect, test, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { openDesk } from './text/worker.ts'
import { connect, serve } from './worker.ts'

class Channel extends EventTarget {
  postMessage = vi.fn()
  terminate = vi.fn()
  reply(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}
interface Tool {
  read(): Promise<string>
}
function setup() {
  const port = new Channel()
  const handle = connect<Tool>(port as unknown as Worker, ['read'])
  return { port, handle }
}
afterEach(() => vi.unstubAllGlobals())
test('引擎异常 后台线程报错后关闭请求复用同一错误且只记一次', async () => {
  diagnostics.open('')
  const { port, handle } = setup()
  const one = handle.read()
  const two = handle.read()
  port.dispatchEvent(new Event('error'))
  const errors = await Promise.allSettled([one, two])
  expect(errors[0]?.status === 'rejected' && errors[0].reason).toBe(errors[1]?.status === 'rejected' && errors[1].reason)
  await expect(handle.read()).rejects.toThrow('worker.closed')
  expect(JSON.parse(diagnostics.export()).events).toHaveLength(1)
})

test('只把一次性打开书稿的字节交给后台，避免整本复制', async () => {
  const port = new Channel()
  vi.stubGlobal('Worker', function mockWorker() {
    return port
  })
  const desk = openDesk()
  const bytes = new Uint8Array([1, 2, 3])
  const opened = desk.open(bytes)
  expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ name: 'open' }), [bytes.buffer])
  port.reply({ id: 1, ok: {} })
  await opened
  desk.close()
})

test('关闭会拒绝所有未完成的请求，重复关闭和关闭后再请求都不会再碰线程', async () => {
  const { port, handle } = setup()
  const requests = [handle.read(), handle.read()]
  handle.close()
  handle.close()
  const result = await Promise.allSettled(requests)
  expect(result.map((r) => r.status === 'rejected' && r.reason.message)).toEqual(['worker.closed', 'worker.closed'])
  await expect(handle.read()).rejects.toThrow('worker.closed')
  expect(port.terminate).toHaveBeenCalledTimes(1)
  expect(port.postMessage).toHaveBeenCalledTimes(2)
})

test.each(['error', 'messageerror'])('线程发生 %s 时不再等待，也不发送新请求', async (event) => {
  const { port, handle } = setup()
  const pending = handle.read()
  port.dispatchEvent(new Event(event))
  expect(port.terminate).toHaveBeenCalledTimes(1)
  await expect(pending).rejects.toThrow('worker.failed')
  await expect(handle.read()).rejects.toThrow('worker.closed')
})
test('回信按编号交给原请求，保留导入错误码，意外错误不透传正文', async () => {
  const { port, handle } = setup()
  const work = [handle.read(), handle.read(), handle.read()]
  port.reply({ id: 2, error: 'drm' })
  port.reply({ id: 3, error: '书里的一段正文' })
  port.reply({ id: 1, ok: '完成' })
  expect((await Promise.allSettled(work)).map((r) => (r.status === 'rejected' ? r.reason.message : r.value))).toEqual(['完成', 'drm', 'worker.failed'])
  handle.close()
})
test('送不出去的请求立即失败，不把底层报错带到画面', async () => {
  const { port, handle } = setup()
  port.postMessage.mockImplementation(() => {
    throw new Error('正文')
  })
  await expect(handle.read()).rejects.toThrow('worker.failed')
  handle.close()
})
test('线程只返回已知错误码，不发送异常原文', async () => {
  let answer!: (event: { data: unknown }) => Promise<void>
  const send = vi.fn()
  vi.stubGlobal('addEventListener', (_: string, listener: typeof answer) => {
    answer = listener
  })
  vi.stubGlobal('postMessage', send)
  serve<Tool>({
    async read() {
      throw new Error('原文')
    },
  })
  await answer({ data: { id: 1, name: 'read', args: [] } })
  expect(send).toHaveBeenCalledWith({ id: 1, error: 'worker.failed' })
})
