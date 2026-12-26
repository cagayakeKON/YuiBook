import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { codeOf, Device, joined, PASSWORD, type Server, startServer } from '../../apps/server/src/testing/device.ts'
import { Dexie } from '../../apps/web/src/testing/storage.ts'
import { memoryDb } from './memory.ts'

// 每条都要开几次应用、登录几次，电脑忙的时候会超过平时的 5 秒
vi.setConfig({ testTimeout: 30_000 })

/**
 * 换同步服务器：两台真的服务器，真的账号、同步和归属表，只有浏览器是假的。
 * 假的浏览器照真的规矩：Cookie 按主机分开、omit 时不带、跳转不跟；每个请求都记下来，看有没有交错地方。
 */
const BOOKS = 'https://books.yui.test'
const SYNC = 'https://sync.yui.test'
const EMAIL = 'yui@example.com'
const [PASSWORD_A, PASSWORD_B] = [`${PASSWORD} of A`, `${PASSWORD} of B`]
const text = (n: number) => `books/b1/text/c00${n}.json`

interface Sent {
  to: string
  what: string
  cookie: string
  headers: Record<string, string>
  body: string
}
let a: Server
let b: Server
let browser: ReturnType<typeof makeBrowser>
const pages: { close(): void }[] = []

function makeBrowser(servers: Server[]) {
  const jar = new Map<string, Device>()
  const sent: Sent[] = []
  const down = new Set<string>()
  /** 这几个地址收到了，却一直不回答 */
  const stuck = new Set<string>()
  const store = new Map<string, string>()
  const ask = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const { origin, pathname, search } = new URL(input, BOOKS)
    const server = servers.find((s) => s.url === origin)
    if (!server) throw new Error(`连了不认识的地址：${origin}`)
    if (origin !== BOOKS && init.redirect === undefined) throw new Error('另一个网址要写明怎么跳转')
    const own = jar.get(origin) ?? new Device(server, 'ipad', BOOKS)
    jar.set(origin, own)
    // 不写就是 same-origin
    const trusts = init.credentials === 'include' || (init.credentials !== 'omit' && origin === BOOKS)
    const device = trusts ? own : new Device(server, 'ipad', BOOKS)
    const headers = (init.headers ?? {}) as Record<string, string>
    sent.push({ to: origin, what: `${init.method} ${pathname}`, cookie: [...device.cookies.keys()].join(), headers, body: typeof init.body === 'string' ? init.body : '' })
    if (stuck.has(pathname)) await new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal?.reason)))
    if (down.has(origin)) throw new TypeError('Failed to fetch')
    const reply = await device.ask(init.method ?? 'GET', `${pathname}${search}`, init.body as string | undefined, { ...headers, 'sec-fetch-site': origin === BOOKS ? 'same-origin' : 'same-site' })
    init.signal?.throwIfAborted()
    return reply
  }
  return { jar, sent, down, stuck, store, ask, to: (origin: string) => sent.filter((s) => s.to === origin) }
}

/** 重新打开一页：所有模块都是新的，只有浏览器里存着的还在 */
async function open() {
  const events = new EventTarget()
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const [reload, assign, replaceState] = [vi.fn(), vi.fn(), vi.fn()]
  const bells: { url: string; credentials: boolean; closed: boolean }[] = []
  class Bell {
    static CLOSED = 2
    readyState = 1
    readonly it: (typeof bells)[number]
    constructor(url: string, { withCredentials = false } = {}) {
      this.it = { url, credentials: withCredentials, closed: false }
      bells.push(this.it)
    }
    close() {
      this.it.closed = true
    }
  }
  /** 几个标签页共用一份全局的东西，轮到哪一页就换成它的 */
  const front = () => {
    vi.stubGlobal('EventSource', Bell)
    vi.stubGlobal('document', page)
    vi.stubGlobal('history', { replaceState })
    vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
    vi.stubGlobal('location', { reload, assign, origin: BOOKS, host: new URL(BOOKS).host, hostname: new URL(BOOKS).hostname, href: `${BOOKS}/` })
  }
  front()
  vi.resetModules()
  const space = await import('../../apps/web/src/data/space.ts')
  await space.verifySpace()
  const user = await import('../../apps/web/src/data/account.ts')
  const sync = await import('../../apps/web/src/data/sync/index.ts')
  const connection = await import('../../apps/web/src/data/connection.ts')
  const server = await import('../../apps/web/src/data/sync/server.ts')
  const { cloud } = await import('../../apps/web/src/data/content/cloud.ts').then((m) => ({ cloud: () => m.cloud }))
  const { CONTENT_DB, Files } = await import('../../apps/web/src/data/content/files.ts')
  const content = new Files(CONTENT_DB)
  const quiet = { isLive: () => true, isUsed: () => false, keepsMine: async () => false, onRows: () => undefined, nameOf: () => undefined, onFiles: () => undefined, onDone: () => undefined }
  user.watchAccount('ipad')
  sync.openSync(memoryDb(), quiet)
  await sync.syncNow()
  const files = async () => (await content.files.toArray()).map((f) => f.path).sort()
  const why = (work: Promise<unknown>) => work.then(() => 'ok', server.troubleOf)
  const close = () => {
    sync.stopSync()
    content.close()
  }
  const it = { ...space, ...user, ...sync, ...connection, ...server, cloud, content, files, why, close, front, events, page, reload, replaceState, bells, write: (n: number, by: string) => content.files.put({ path: text(n), data: { by } }) }
  pages.push(it)
  return it
}
type Page = Awaited<ReturnType<typeof open>>
/** 登录，第一次时说清楚本机的东西放不放进去 */
async function arrive(page: Page, password: string, how: 'keep' | 'separate' = 'separate'): Promise<Page> {
  const who = await page.signIn(EMAIL, password)
  const next = await page.settle(who)
  if (typeof next === 'object') {
    if (how === 'keep') await page.keepHere(who)
    else await page.startEmpty(who)
  }
  if (!page.movedElsewhere()) return page
  page.close()
  return open()
}
const switchTo = async (page: Page, server: string) => {
  if (server) expect(await page.checkServer(server, new AbortController().signal)).toEqual({ trouble: null })
  return page.switchServer(server)
}
/** 这台服务器上，这个账号有哪几个文件 */
async function filesOn(server: Server, password: string): Promise<string[]> {
  const device = new Device(server)
  await device.signIn(EMAIL, password)
  const { body } = await device.send('GET', '/api/files?after=0')
  return (body.files as { path: string; file: unknown }[]).filter((f) => f.file).map((f) => f.path)
}
/** 另一台设备放了一个文件进来。返回那一段的地址 */
async function putFrom(server: Server, password: string, n: number): Promise<string> {
  const device = new Device(server)
  await device.signIn(EMAIL, password)
  const bytes = new TextEncoder().encode(JSON.stringify({ by: 'another device' }))
  const hash = createHash('sha256').update(bytes).digest('hex')
  const part = `/api/files/parts/${hash}`
  expect((await device.ask('PUT', part, bytes, { 'content-type': 'application/octet-stream' })).ok).toBe(true)
  const { epoch } = (await device.send('GET', '/api/files?after=0')).body
  expect((await device.send('POST', '/api/files/save', { epoch, path: text(n), seq: 0, size: bytes.length, type: 'application/json', parts: [hash] })).body.state).toBe('saved')
  return part
}

beforeEach(async () => {
  a = await startServer(undefined, undefined, { url: BOOKS })
  b = await startServer(undefined, undefined, { url: SYNC, trustedOrigins: [BOOKS] })
  for (const [server, password] of [
    [a, PASSWORD_A],
    [b, PASSWORD_B],
  ] as const)
    await new Device(server).useLink(codeOf(server.accounts.invite()), EMAIL, password)
  // 两台上的账号，编号和邮箱都一样
  const { id } = a.db.prepare('SELECT id FROM user').get() as { id: string }
  b.db.pragma('foreign_keys = OFF')
  const old = (b.db.prepare('SELECT id FROM user').get() as { id: string }).id
  b.db.prepare('UPDATE user SET id = ? WHERE id = ?').run(id, old)
  b.db.prepare('UPDATE account SET userId = ?, accountId = ? WHERE userId = ?').run(id, id, old)
  b.db.prepare('DELETE FROM session').run()
  browser = makeBrowser([a, b])
  vi.stubGlobal('localStorage', { getItem: (key: string) => browser.store.get(key) ?? null, setItem: (key: string, value: string) => void browser.store.set(key, value) })
  vi.stubGlobal('fetch', browser.ask)
})
afterEach(async () => {
  for (const page of pages.splice(0)) page.close()
  await new Promise((done) => setTimeout(done, 20))
  vi.unstubAllGlobals()
  Dexie.dependencies.indexedDB = new IDBFactory()
  a.close()
  b.close()
})

describe('从 A 换到 B，再换回 A', () => {
  test('编号和邮箱都一样的两个账号各用各的；没交的、访客的都还在；登录和密码不会交给另一台', async () => {
    // 没有登录时放进来的，不并进账号
    let page = await open()
    await page.write(1, 'guest')
    page = await arrive(page, PASSWORD_A)
    const spaceA = page.SPACE
    await page.write(2, 'a')
    await page.syncNow()
    expect(await filesOn(a, PASSWORD_A)).toEqual([text(2)])
    // 最后改的一处还没有交，换的时候先交给 A
    await page.write(3, 'a, last')
    expect(await switchTo(page, SYNC)).toBe('moving')
    expect(page.replaceState).toHaveBeenCalledWith(null, '', '/settings#account')
    expect(page.reload).toHaveBeenCalledOnce()
    expect(await filesOn(a, PASSWORD_A)).toEqual([text(2), text(3)])
    expect(browser.jar.get(BOOKS)?.cookies.size).toBe(0)
    expect(page.bells.every((bell) => bell.closed)).toBe(true)
    page.close()

    // B：先是访客，看得到原来访客的东西，看不到 A 的
    page = await open()
    expect([page.serverHere(), page.accountHere()]).toEqual([SYNC, null])
    expect(await page.files()).toEqual([text(1)])
    expect(browser.to(SYNC).map((s) => [s.what, s.cookie, s.headers])).toEqual([['GET /api/server', '', {}]])
    page = await arrive(page, PASSWORD_B)
    expect(page.accountHere()?.id).toBe((a.db.prepare('SELECT id FROM user').get() as { id: string }).id)
    expect(page.SPACE).not.toBe(spaceA)
    expect(await page.files()).toEqual([])
    expect(page.bells.at(-1)).toMatchObject({ url: `${SYNC}/api/sync/stream`, credentials: true })
    await page.write(4, 'b')
    await page.syncNow()
    expect(page.useSync.getState()).toMatchObject({ trouble: null, waiting: 0 })
    expect(await page.cloud().listen(text(4))).toMatch(new RegExp(`^${SYNC}/api/files/listen/`))
    expect(await filesOn(b, PASSWORD_B)).toEqual([text(4)])
    expect(await filesOn(a, PASSWORD_A)).toEqual([text(2), text(3)])
    // B 上别的设备加的也拿得到
    await putFrom(b, PASSWORD_B, 5)
    await page.syncNow()
    await page.cloud().need([text(5)])
    expect(await page.files()).toEqual([text(4), text(5)])
    // 停在 B 上没交完的，也留得住
    browser.down.add(SYNC)
    await page.write(6, 'b, waiting')
    page.close()
    page = await open()
    expect(page.serverHere()).toBe(SYNC)
    expect(await page.why(page.switchServer(''))).toBe('offline')
    expect(page.reload).not.toHaveBeenCalled()
    expect(await page.switchServer('', { local: true })).toBe('moving')
    page.close()

    // 回到 A
    page = await open()
    expect([page.serverHere(), page.accountHere()]).toEqual(['', null])
    expect(await page.files()).toEqual([text(1)])
    page = await arrive(page, PASSWORD_A)
    expect(page.SPACE).toBe(spaceA)
    expect(await page.files()).toEqual([text(2), text(3)])
    expect(page.bells.at(-1)).toMatchObject({ url: '/api/sync/stream', credentials: false })
    await page.syncNow()
    expect(await filesOn(a, PASSWORD_A)).toEqual([text(2), text(3)])
    page.close()

    // 再去 B：上次没交的接着交
    browser.down.clear()
    page = await open()
    await switchTo(page, SYNC)
    page.close()
    page = await arrive(await open(), PASSWORD_B)
    expect(await page.files()).toEqual([text(4), text(5), text(6)])
    await page.syncNow()
    expect((await filesOn(b, PASSWORD_B)).sort()).toEqual([text(4), text(5), text(6)])

    const [toA, toB] = [browser.to(BOOKS), browser.to(SYNC)]
    expect(toB.some((s) => s.body.includes(PASSWORD_A))).toBe(false)
    expect(toA.some((s) => s.body.includes(PASSWORD_B))).toBe(false)
    // 换过去的那几次，只在登录以后才带那一台自己的 Cookie
    expect(new Set(toA.map((s) => s.cookie))).toEqual(new Set(['', '__Secure-yuibook.session_token']))
    expect(toB.every((s) => s.what !== 'GET /api/server' || s.cookie === '')).toBe(true)
  })

  test('第一次登录 B 时，访客的东西放不放进去仍然由用户说；放进去了只属于 B', async () => {
    let page = await open()
    await page.write(1, 'guest')
    await switchTo(page, SYNC)
    // 没有登录的不用重新打开
    expect([page.serverHere(), page.useAccount.getState().server, page.movedElsewhere()]).toEqual([SYNC, SYNC, false])
    const who = await page.signIn(EMAIL, PASSWORD_B)
    expect(await page.settle(who)).toMatchObject({ personal: true })
    await page.keepHere(who)
    await page.syncNow()
    expect(await filesOn(b, PASSWORD_B)).toEqual([text(1)])
    expect(browser.to(BOOKS)).toEqual([])
    await switchTo(page, '')
    page.close()
    page = await arrive(await open(), PASSWORD_A)
    expect(await page.files()).toEqual([])
    await page.syncNow()
    expect(await filesOn(a, PASSWORD_A)).toEqual([])
  })

  test('以前的安装没有记服务器：升级后照常是 A，换过去再回来还是那一套', async () => {
    const { id } = a.db.prepare('SELECT id FROM user').get() as { id: string }
    const old = JSON.stringify({ now: '', all: [{ key: '', account: id, email: EMAIL }], next: 1 })
    browser.store.set('yuibook.spaces', old)
    const registry = new Dexie('yuibook.registry')
    registry.version(1).stores({ spaces: 'id' })
    await registry.table('spaces').put({ id: 'current', text: old })
    registry.close()
    const before = new Dexie('yuibook-content')
    before.close()
    let page = await open()
    expect([page.serverHere(), page.SPACE, page.accountHere()]).toEqual(['', '', { id, email: EMAIL }])
    expect(browser.store.get('yuibook.spaces')).toBe(old)
    await page.write(1, 'legacy')
    await switchTo(page, SYNC)
    page.close()
    page = await arrive(await open(), PASSWORD_B)
    expect(await page.files()).toEqual([])
    await switchTo(page, '')
    page.close()
    page = await arrive(await open(), PASSWORD_A)
    expect([page.SPACE, await page.files()]).toEqual(['', [text(1)]])
    // 旧版应用读到这张表，也不会把 B 的账号当成 A 的
    const saved = JSON.parse(browser.store.get('yuibook.spaces') ?? '') as { all: { account: string | null }[] }
    expect(saved.all.filter((s) => s.account === id)).toHaveLength(1)
    expect(saved.all.some((s) => s.account === `${SYNC}#${id}`)).toBe(true)
  })
})

describe('没有换成时，原来的不动', () => {
  test('没有试过、试了不行的不能换；服务器连不上时先停下，说明以后才能只在本机断开', async () => {
    let page = await arrive(await open(), PASSWORD_A, 'keep')
    const before = browser.store.get('yuibook.spaces')
    expect(await page.why(page.switchServer(SYNC))).toBe('protocol')
    browser.down.add(SYNC)
    expect(await page.checkServer(SYNC, new AbortController().signal)).toEqual({ trouble: 'unreachable' })
    expect(await page.why(page.switchServer(SYNC))).toBe('protocol')
    browser.down.clear()
    await page.checkServer(SYNC, new AbortController().signal)
    browser.down.add(BOOKS)
    await page.write(1, 'waiting')
    expect(await page.why(page.switchServer(SYNC))).toBe('offline')
    expect(browser.store.get('yuibook.spaces')).toBe(before)
    browser.down.clear()
    // 原来的还能接着同步
    await page.syncNow()
    expect(page.useSync.getState()).toMatchObject({ trouble: null, waiting: 0 })
    browser.down.add(BOOKS)
    await page.write(2, 'waiting')
    expect(await page.switchServer(SYNC, { local: true })).toBe('moving')
    // 那边的登录还在 A 自己那里，没有带给 B
    expect(browser.jar.get(BOOKS)?.cookies.size).toBe(1)
    expect(browser.to(SYNC).every((s) => s.cookie === '')).toBe(true)
    page.close()
    browser.down.clear()
    page = await open()
    await switchTo(page, '')
    page = await arrive(page, PASSWORD_A)
    await page.syncNow()
    expect(await filesOn(a, PASSWORD_A)).toEqual([text(1), text(2)])
  })

  test('退出成了，本机却存不下：还是原来的账号，重新打开也不会换过去', async () => {
    let page = await arrive(await open(), PASSWORD_A, 'keep')
    await page.checkServer(SYNC, new AbortController().signal)
    const before = browser.store.get('yuibook.spaces')
    const real = Dexie.prototype.transaction
    const broken = vi.spyOn(Dexie.prototype, 'transaction').mockImplementation(function (this: { name: string }, ...args: unknown[]) {
      if (this.name === 'yuibook.registry') throw new Error('quota')
      return Reflect.apply(real, this, args)
    } as never)
    await expect(page.switchServer(SYNC)).rejects.toThrow('quota')
    broken.mockRestore()
    expect(browser.store.get('yuibook.spaces')).toBe(before)
    expect(page.reload).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(page.useAccount.getState().trouble).toBe('signedOut'))
    page.close()
    page = await open()
    expect([page.serverHere(), page.accountHere()?.email]).toEqual(['', EMAIL])
    expect(await page.settle(await page.signIn(EMAIL, PASSWORD_A))).toBe('done')
  })
})

describe('别的标签页和正在传的', () => {
  test('一个标签页换了，另一个旧的不再发请求，醒来就重新打开；它登录时也不会交错', async () => {
    const stale = await arrive(await open(), PASSWORD_A, 'keep')
    const page = await open()
    await switchTo(page, SYNC)
    const before = browser.sent.length
    await stale.write(1, 'stale')
    await stale.syncNow()
    expect(await stale.why(stale.signIn(EMAIL, PASSWORD_A))).toBe('moved')
    expect(browser.sent).toHaveLength(before)
    stale.front()
    stale.page.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(stale.reload).toHaveBeenCalledOnce())
    stale.events.dispatchEvent(new Event('storage'))
    expect(stale.reload).toHaveBeenCalledOnce()
    // 自己换好的那一页，从浏览记录里回来也要重新打开
    page.reload.mockClear()
    page.front()
    page.events.dispatchEvent(new Event('pageshow'))
    await vi.waitFor(() => expect(page.reload).toHaveBeenCalledOnce())
  })

  test('下载到一半换了服务器：停下，晚到的不存，任务当作没有网留着', async () => {
    const page = await arrive(await open(), PASSWORD_A, 'keep')
    const part = await putFrom(a, PASSWORD_A, 1)
    await page.syncNow()
    browser.stuck.add(part)
    const down = page.downloadBook('b1')
    const running = down.step().catch((error: unknown) => page.transferCode(error))
    await vi.waitFor(() => expect(browser.sent.some((s) => s.what === `GET ${part}`)).toBe(true))
    await page.checkServer(SYNC, new AbortController().signal)
    expect(await page.switchServer(SYNC, { local: true })).toBe('moving')
    expect(await running).toBe('offline')
    down.close()
    expect(await page.files()).toEqual([])
    expect(browser.to(SYNC).map((s) => s.what)).toEqual(['GET /api/server'])
  })
})

test('同一台主机上的另一个端口：先从旧的退出，退不了就不换', async () => {
  const near = `${BOOKS}:8443`
  const c = await startServer(undefined, undefined, { url: near, trustedOrigins: [BOOKS] })
  browser = makeBrowser([a, c])
  vi.stubGlobal('fetch', browser.ask)
  try {
    const page = await arrive(await open(), PASSWORD_A, 'keep')
    expect(await page.checkServer(near, new AbortController().signal)).toEqual({ trouble: null })
    browser.down.add(BOOKS)
    expect(await page.why(page.switchServer(near, { local: true }))).toBe('sameHost')
    expect(page.reload).not.toHaveBeenCalled()
    browser.down.clear()
    expect(await page.switchServer(near)).toBe('moving')
    expect(browser.jar.get(BOOKS)?.cookies.size).toBe(0)
  } finally {
    c.close()
  }
})

test('原来通过检查的服务器不再信任本站时，停止登录，不发送密码和邀请链接', async () => {
  const page = await open()
  await switchTo(page, SYNC)
  const ask = vi.fn(async (_input: string, _init: RequestInit) => Response.json({ app: 'yuibook', protocols: [1], url: SYNC, trusted: false, site: 'cross-site' }))
  vi.stubGlobal('fetch', ask)
  expect(await page.checkServer(SYNC, new AbortController().signal)).toEqual({ trouble: 'untrusted' })
  expect(page.isChecked(SYNC)).toBe(false)
  expect(await page.why(page.signIn(EMAIL, PASSWORD_B))).toBe('protocol')
  expect(await page.why(page.openLink('invitation', PASSWORD_B, EMAIL))).toBe('protocol')
  expect(ask).toHaveBeenCalledTimes(3)
  for (const [url, init] of ask.mock.calls) {
    expect(url).toBe(`${SYNC}/api/server`)
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit' })
    expect(init.body).toBeUndefined()
  }
})

test('浏览器不留另一台的登录时，说明原因，还是访客', async () => {
  const page = await open()
  await switchTo(page, SYNC)
  const real = browser.ask
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const reply = await real(input, init)
    browser.jar.get(SYNC)?.cookies.clear()
    return reply
  })
  expect(await page.why(page.signIn(EMAIL, PASSWORD_B))).toBe('cookies')
  expect(page.accountHere()).toBeNull()
})

test('链接只交给发它的那一台', async () => {
  const other = await joined(b, 'admin@example.com', { admin: true })
  expect(other).toBeDefined()
  const page = await open()
  const [fromA, fromB] = [a.accounts.invite().url, b.accounts.invite().url]
  expect(page.codeIn(fromA)).toEqual({ code: codeOf({ url: fromA }) })
  expect(page.codeIn(`邀请链接，只能用一次：\n${fromB}`)).toEqual({ code: codeOf({ url: fromB }), from: 'sync.yui.test' })
  expect(page.codeIn(fromB.replace('https://', ''))).toMatchObject({ from: 'sync.yui.test' })
  expect(page.codeIn('abc')).toEqual({ code: 'abc' })
  await switchTo(page, SYNC)
  expect(page.codeIn(fromB)).toEqual({ code: codeOf({ url: fromB }) })
  expect(page.codeIn(fromA)).toMatchObject({ from: 'books.yui.test' })
  // 只有代码时看不出是谁发的，不猜
  expect(page.codeIn('abc')).toEqual({ code: 'abc', whole: true })
  expect(await page.checkLink(page.codeIn(fromB).code)).toEqual({ kind: 'invite' })
})
