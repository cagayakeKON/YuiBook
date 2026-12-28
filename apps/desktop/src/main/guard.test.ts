import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { allowed, answer, type Kind, reasonOf } from './guard.ts'

type Handler = (event: unknown, value: unknown) => Promise<unknown>
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, run: Handler) => handlers.set(name, run) } }))

const kinds = new Map<number, Kind>([
  [1, 'app'],
  [2, 'mini'],
  [3, 'quick'],
])
const main = { routingId: 5, processId: 9, origin: 'https://localhost', url: 'https://localhost/read/yume', parent: null }
const from = (id: number, frame: object | null = {}, gone = false) => ({ sender: { id, mainFrame: main, isDestroyed: () => gone }, senderFrame: frame && { ...main, ...frame } }) as unknown as Parameters<typeof allowed>[0]

test('只认自己开的窗口里最外层的那一页，来源要一字不差', () => {
  expect(allowed(from(1), 'app', kinds)).toBe(true)
  for (const [why, event] of Object.entries({
    没有登记过的窗口: from(7),
    已经关掉: from(1, {}, true),
    那一页已经走了: from(1, null),
    嵌在里面的: from(1, { parent: main }),
    别的框架: from(1, { routingId: 6 }),
    别的进程: from(1, { processId: 8 }),
    别的来源: from(1, { origin: 'https://localhost.evil.test' }),
    带端口的: from(1, { origin: 'https://localhost:444', url: 'https://localhost:444/' }),
    不加密的: from(1, { origin: 'http://localhost', url: 'http://localhost/' }),
    空的来源: from(1, { origin: 'null', url: 'about:blank' }),
    网址读不懂: from(1, { url: 'nothing' }),
    小窗的页面: from(1, { url: 'https://localhost/mini.html' }),
  }))
    expect(allowed(event, 'app', kinds), why).toBe(false)
})
test('小窗和快捷查询窗只能用自己的那座桥', () => {
  expect(allowed(from(2, { url: 'https://localhost/mini.html' }), 'mini', kinds)).toBe(true)
  expect(allowed(from(2, { url: 'https://localhost/mini.html' }), 'app', kinds)).toBe(false)
  expect(allowed(from(2, { url: 'https://localhost/quick.html' }), 'mini', kinds)).toBe(false)
  expect(allowed(from(3, { url: 'https://localhost/quick.html' }), 'quick', kinds)).toBe(true)
  expect(allowed(from(2), 'mini', kinds)).toBe(false)
})
test('先核对是谁，再核对内容；出错时只说一个短的原因，不带路径', async () => {
  const seen = vi.fn(() => {
    throw Object.assign(new Error("ENOENT: no such file, open 'C:\\Users\\me\\secret.epub'"), { code: 'ENOENT' })
  })
  const failed = vi.fn()
  answer('app', { read: z.strictObject({ id: z.string() }) }, { read: seen }, failed)
  const call = handlers.get('yuibook:app:read') as Handler
  expect(await call(from(1), { id: 'a' })).toEqual({ ok: false, code: 'desktop.sender' })
  expect(seen).not.toHaveBeenCalled()
  const { own } = await import('./guard.ts')
  own({ id: 1, once: vi.fn() } as never, 'app')
  expect(await call(from(1), { id: 'a', path: 'C:\\' })).toEqual({ ok: false, code: 'desktop.input' })
  expect(seen).not.toHaveBeenCalled()
  expect(await call(from(1), { id: 'a' })).toEqual({ ok: false, code: 'files.missing' })
  expect(failed).toHaveBeenCalledWith('read', 'files.missing')
  expect(reasonOf(Object.assign(new Error('x'), { code: 'ENOSPC' }))).toBe('storage.full')
  expect(reasonOf(new Error('space.changed'))).toBe('space.changed')
  expect(reasonOf('C:\\Users\\me')).toBe('desktop.failed')
})
