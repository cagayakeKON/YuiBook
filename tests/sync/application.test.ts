import 'fake-indexeddb/auto'
import { shapes } from '@yuibook/shared'
import { afterEach, expect, test, vi } from 'vitest'
import { Device, joined, PASSWORD, startServer } from '../../apps/server/src/testing/device.ts'
import * as user from '../../apps/web/src/data/account.ts'
import { cloud } from '../../apps/web/src/data/content/cloud.ts'
import { CONTENT_DB, Files } from '../../apps/web/src/data/content/files.ts'
import { nameHere, verifySpace } from '../../apps/web/src/data/space.ts'
import * as sync from '../../apps/web/src/data/sync/index.ts'
import { ServerTrouble } from '../../apps/web/src/data/sync/server.ts'
import { memoryDb } from './memory.ts'

afterEach(() => vi.unstubAllGlobals())

test('访客没有登录也能阅读，传输要登录，网络和文件错误分开提示', async () => {
  await user.refreshAccount()
  expect(user.useAccount.getState().account).toBeNull()
  await sync.bringFiles([])
  await sync.freshen('b1')
  await sync.syncNow()
  expect(() => sync.uploadBook('b1')).toThrow('signedOut')
  expect(() => sync.downloadBook('b1')).toThrow('signedOut')
  expect(sync.transferCode(Error('local'))).toBe('')
  for (const [reason, code] of [
    ['offline', 'offline'],
    ['full', 'cloud.full'],
    ['signedOut', 'cloud.signedOut'],
    ['otherAccount', 'cloud.signedOut'],
    ['notFound', 'cloud.gone'],
    ['broken', 'cloud.broken'],
  ] as const)
    expect(sync.transferCode(new ServerTrouble(reason))).toBe(code)
})

test('浏览器入口连接本机测试服务器，上传、同步和删除均以服务端确认为准', async () => {
  const server = await startServer()
  const client = new Device(server)
  const content = new Files(CONTENT_DB)
  const db = memoryDb()
  const done = vi.fn()
  const arrived = vi.fn()
  const off = sync.onSynced(done)
  const stop = sync.onArrive(arrived)
  let online = true
  let live = true
  const store = new Map<string, string>()
  const reload = vi.fn()
  const assign = vi.fn()
  const events = new EventTarget()
  class Bell {
    static CLOSED = 2
    readyState = 1
    onmessage?: (e: { data: string }) => void
    onerror?: () => void
    close = vi.fn()
    constructor() {
      bells.push(this)
    }
  }
  const bells: Bell[] = []
  vi.stubGlobal('EventSource', Bell)
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn() })
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) })
  vi.stubGlobal('location', { reload, assign, origin: server.url, host: new URL(server.url).host })
  vi.stubGlobal('fetch', async (path: string, opt: RequestInit) => {
    if (!online) throw new TypeError()
    return client.ask(opt.method ?? 'GET', path, opt.body as string | Uint8Array<ArrayBuffer> | undefined, opt.headers as Record<string, string>)
  })
  const email = 'local@example.com'
  try {
    await verifySpace()
    user.watchAccount('ipad')
    const { code } = user.codeIn(server.accounts.invite(true).url)
    expect(await user.checkLink(code)).toEqual({ kind: 'invite' })
    const me = await user.openLink(code, PASSWORD, email)
    expect(await user.settle(me)).toBe('done')
    expect(user.useAccount.getState().account).toMatchObject({ email, admin: true })
    const other = await joined(server, 'other@example.com')
    const invite = await user.admin.invite()
    expect((await user.admin.people()).people).toHaveLength(2)
    await user.admin.removeInvite(invite.id)
    const password = await user.admin.resetLink((await other.account()).id)
    expect(await user.checkLink(user.codeIn(password.url).code)).toMatchObject({ kind: 'reset' })
    const second = new Device(server)
    await second.signIn(email)
    await user.refreshAccount()
    const otherDevice = user.useAccount.getState().account?.devices.find((d) => !d.current)
    expect(otherDevice).toBeDefined()
    await user.signOutDevice(otherDevice?.id ?? '')
    await user.changePassword(PASSWORD, `${PASSWORD}X`)
    await user.giveUp()
    await user.refreshAccount()
    expect(user.useAccount.getState().trouble).toBe('signedOut')
    expect(await user.settle(await user.signIn(email, `${PASSWORD}X`))).toBe('done')
    expect(nameHere('books')).toBe('books')
    sync.openSync(db, { isLive: () => live, isUsed: () => false, keepsMine: async () => false, onRows: vi.fn(), nameOf: () => undefined, onFiles: vi.fn(), onDone: vi.fn() })
    await sync.syncNow()
    expect(sync.useSync.getState().trouble).toBeNull()
    expect(done).toHaveBeenCalled()
    expect(bells).toHaveLength(1)
    db.edit('notes', 'n', () => ({ v: 1, text: 'local' }), 1)
    const path = 'books/b1/text/c001.json'
    await content.files.put({ path, data: { n: 1 } })
    await sync.syncNow()
    expect(sync.useSync.getState()).toMatchObject({ trouble: null, waiting: 0 })
    expect((await sync.spaceLeft()).used).toBeGreaterThan(0)
    expect(cloud.has(path)).toBe(true)
    expect(await cloud.listen(path)).toContain('/api/files/listen/')
    expect(await cloud.listen('missing')).toBeNull()
    expect(cloud.under(path)).toEqual([])
    await cloud.need([path])
    await sync.bringFiles([path])
    sync.follow('b1')
    await sync.freshen('b1')
    const { cleanup } = await import('../../apps/web/src/data/index.ts')
    online = false
    await expect(cleanup.clear('b1', 'speech')).rejects.toThrow()
    online = true
    await cleanup.clear('b1', 'speech')
    const down = sync.downloadBook('b1')
    await down.step()
    down.close()
    const up = sync.uploadBook('b1')
    await up.step()
    up.close()
    await vi.waitFor(() => expect(sync.useCloud.getState().books.get('b1')?.size).toBeGreaterThan(0))
    expect(bells[0]?.onmessage).toBeDefined()
    expect(() => bells[0]?.onmessage?.({ data: '{' })).not.toThrow()
    const { diagnostics } = await import('../../apps/web/src/diagnostics.ts')
    expect(diagnostics.export()).toContain('protocol')
    bells[0]?.onmessage?.({ data: JSON.stringify({ records: 9, files: 0, rows: 2 }) })
    await sync.syncNow()
    const clear = vi.fn(async () => {})
    await expect(sync.forgetBook('b1', clear)).rejects.toThrow('broken')
    expect(clear).not.toHaveBeenCalled()
    live = false
    db.edit('books', 'b1', () => ({ v: 1, title: 'book', lang: 'ja', explainLang: 'zh-Hans', chapters: ['one'], look: { seed: ['#445566', null, null], shape: shapes[0] }, cover: { kind: 'art' }, addedAt: 1, removedAt: 2 }), 2)
    await sync.syncNow()
    await sync.forgetBook('b1', clear)
    await sync.syncNow()
    expect(clear).toHaveBeenCalledOnce()
    expect(cloud.has(path)).toBe(false)
    online = false
    await sync.syncNow()
    expect(sync.useSync.getState().trouble).toBe('offline')
    await expect(user.signOut()).rejects.toThrow('offline')
    online = true
    expect(await user.signOut()).toBe('moving')
    expect(assign).toHaveBeenCalledWith('/')
    await sync.syncNow()
    expect(cloud.has(path)).toBe(false)
  } finally {
    online = true
    await user.giveUp()
    await sync.syncNow()
    off()
    stop()
    content.close()
    server.close()
  }
}, 30000)
