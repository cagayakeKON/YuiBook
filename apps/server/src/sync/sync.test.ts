import { bytesOf, PUSH_MAX, type Pulled, type Pushed, RECORD_MAX, type RecordChange } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Device, joined, type Server, startServer, URL_HERE } from '../testing/device.ts'

let server: Server
beforeEach(async () => {
  server = await startServer()
})
afterEach(() => {
  vi.useRealTimers()
  server.db.close()
})
const NOW = Date.now()
const note = (id: string, text: string, seq = 0, at = NOW): RecordChange => ({ collection: 'notes', id, seq, at, record: { id, v: 1, updatedAt: at, text } })
const gone = (id: string, seq: number, at = NOW): RecordChange => ({ collection: 'notes', id, seq, at, record: null })
const pull = async (d: Device, after = 0, epoch?: string) => (await d.send('GET', `/api/sync/pull?after=${after}${epoch ? `&epoch=${epoch}` : ''}`)) as { status: number; body: Pulled & { problem?: string } }
const epochOf = async (d: Device) => (await pull(d)).body.epoch
const push = async (d: Device, ...changes: RecordChange[]) => (await d.send('POST', '/api/sync/push', { epoch: await epochOf(d), changes })) as { status: number; body: Pushed & { problem?: string } }
const textsOf = ({ changes }: Pulled) => changes.map((c) => c.record?.text ?? null)
/** 同一个账号的另一台设备 */
async function second(first: Device, email: string) {
  const { Device: Make } = await import('../testing/device.ts')
  const other = new Make(first.server, 'iphone')
  expect((await other.signIn(email)).status).toBe(200)
  return other
}

describe('记录在几台设备之间', () => {
  test('一台交上去，另一台从上次的地方接着拉', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const phone = await second(ipad, 'yui@example.com')
    expect((await push(ipad, note('a', '一'), note('b', '二'))).body).toMatchObject({
      saved: [
        { id: 'a', seq: 1 },
        { id: 'b', seq: 2 },
      ],
      changes: [],
      from: 0,
      to: 2,
    })
    const first = (await pull(phone)).body
    expect(first).toMatchObject({ seq: 2, more: false })
    expect(textsOf(first)).toEqual(['一', '二'])
    await push(phone, note('a', '改了', 1))
    const next = (await pull(ipad, 2)).body
    expect(next.changes).toMatchObject([{ id: 'a', seq: 3, record: { text: '改了' } }])
    // 没有新的，还停在原来的号
    expect((await pull(ipad, 3)).body).toMatchObject({ changes: [], seq: 3, more: false })
  })
  test('没有看过最新的就改，不收，把最新的给回去；同一次里别的照样收', async () => {
    const ipad = await joined(server, 'yui@example.com')
    await push(ipad, note('a', '原来'))
    await push(ipad, note('a', '先改的', 1))
    const { body } = await push(ipad, note('a', '后改的', 1), note('b', '别的'))
    expect(body.saved).toEqual([{ collection: 'notes', id: 'b', seq: 3 }])
    expect(body.changes).toMatchObject([{ id: 'a', seq: 2, record: { text: '先改的' } }])
  })
  test('回答没有送到，又交了一遍：结果和交一遍一样', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const first = await push(ipad, note('a', '一'), gone('b', 0))
    const again = await push(ipad, note('a', '一'), gone('b', 0))
    expect(again.body).toMatchObject({ saved: first.body.saved, changes: [], from: 2, to: 2 })
  })
  test('删掉的还留着一行，后来才上线的设备也知道', async () => {
    const ipad = await joined(server, 'yui@example.com')
    await push(ipad, note('a', '一'))
    await push(ipad, gone('a', 1))
    expect((await pull(ipad)).body.changes).toEqual([{ collection: 'notes', id: 'a', seq: 2, at: NOW, record: null }])
  })
  test('很多条分几次给，不重复也不漏', async () => {
    const ipad = await joined(server, 'yui@example.com')
    for (let n = 0; n < 3; n++) await push(ipad, ...Array.from({ length: 150 }, (_, i) => note(`${n}-${i}`, 'x')))
    const seen: string[] = []
    let after = 0
    for (let more = true; more; ) {
      const { body } = await pull(ipad, after)
      seen.push(...body.changes.map((c) => c.id))
      ;({ seq: after, more } = body)
    }
    expect(new Set(seen).size).toBe(450)
    expect(seen).toHaveLength(450)
  })
  test('有大图片的，不会一次全给', async () => {
    const ipad = await joined(server, 'yui@example.com')
    for (const id of ['a', 'b', 'c']) expect((await push(ipad, note(id, 'x'.repeat(1_200_000)))).status).toBe(200)
    expect((await pull(ipad)).body).toMatchObject({ seq: 1, more: true })
    expect((await pull(ipad, 2)).body).toMatchObject({ seq: 3, more: false })
  })
})

describe('时间不准', () => {
  test('写到将来的，按服务器的时间算，并且告诉那台设备；写到过去的照收', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const late = Date.now() + 3600_000
    const { body } = await push(ipad, { collection: 'progress', id: 'p', seq: 0, at: late, record: { id: 'p', updatedAt: late, readAt: late, openedAt: 5, sentenceId: 's' } }, note('old', '旧', 0, 1))
    expect(body.saved).toHaveLength(2)
    expect(body.changes).toHaveLength(1)
    const [fixed] = body.changes
    for (const at of [fixed?.at, fixed?.record?.updatedAt, fixed?.record?.readAt]) expect(Math.abs((at as number) - Date.now())).toBeLessThan(5000)
    expect(fixed?.record).toMatchObject({ openedAt: 5, sentenceId: 's' })
    expect((await pull(ipad)).body.changes[1]).toMatchObject({ id: 'old', at: 1 })
  })
  test('快几秒的不管', async () => {
    const ipad = await joined(server, 'yui@example.com')
    expect((await push(ipad, note('a', '一', 0, Date.now() + 5000))).body.changes).toEqual([])
  })
})

describe('账号之间', () => {
  test('别人的看不到，也改不到；编号一样也是各存各的', async () => {
    const yui = await joined(server, 'yui@example.com')
    const other = await joined(server, 'other@example.com')
    await push(yui, note('a', '我的'))
    expect((await pull(other)).body.changes).toEqual([])
    await push(other, note('a', '别人的'))
    expect(textsOf((await pull(yui)).body)).toEqual(['我的'])
    expect(textsOf((await pull(other)).body)).toEqual(['别人的'])
  })
  test('没有登录、这一页是另一个账号，都不给', async () => {
    const yui = await joined(server, 'yui@example.com')
    const { Device: Make } = await import('../testing/device.ts')
    const nobody = new Make(server)
    for (const [method, path, body] of [
      ['GET', '/api/sync/pull?after=0'],
      ['GET', '/api/sync/stream'],
      ['POST', '/api/sync/push', { epoch: 'x', changes: [note('a', '一')] }],
    ] as const) {
      expect((await nobody.send(method, path, body)).body, path).toEqual({ problem: 'signedOut' })
      expect((await yui.send(method, path, body, { 'x-yuibook-account': 'someone-else' })).body, path).toEqual({ problem: 'otherAccount' })
    }
  })
  test('别的网站发来的修改不收', async () => {
    const yui = await joined(server, 'yui@example.com')
    const { status } = await yui.send('POST', '/api/sync/push', { epoch: await epochOf(yui), changes: [note('a', '一')] }, { origin: 'https://evil.example' })
    expect(status).toBe(400)
    expect((await pull(yui)).body.changes).toEqual([])
  })
})

describe('收不下的', () => {
  test('单条记录按 UTF-8 字节限制，正好够的能存，多一个字节整批退回', async () => {
    const d = await joined(server, 'yui@example.com')
    const size = (c: RecordChange) => bytesOf(JSON.stringify(c.record))
    const left = RECORD_MAX - size(note('a', ''))
    const text = '雨'.repeat(Math.floor(left / 3)) + 'x'.repeat(left % 3)
    const fits = note('a', text)
    const tooBig = note('b', `${text}x`)
    expect([size(fits), size(tooBig)]).toEqual([RECORD_MAX, RECORD_MAX + 1])
    expect((await push(d, fits)).status).toBe(200)
    const reply = await push(d, note('c', '不能单独留下'), tooBig)
    expect([reply.status, reply.body.problem]).toEqual([400, 'badRequest'])
    expect(reply.body).toMatchObject({ rejected: { collection: 'notes', id: 'b' } })
    expect((await pull(d, 1)).body.changes).toEqual([])
  })
  test('格式不对、太多、太大，整个不收，什么都不留下', async () => {
    const yui = await joined(server, 'yui@example.com')
    const epoch = await epochOf(yui)
    const bad = [[], [{ ...note('a', '一'), collection: 'No Such!' }], [{ ...note('a', '一'), id: '' }], [note('ok', '一'), { ...note('a', '一'), at: 1.5 }], Array.from({ length: 201 }, (_, i) => note(String(i), 'x'))]
    for (const changes of bad) expect((await yui.send('POST', '/api/sync/push', { epoch, changes })).status).toBe(400)
    const huge = note('a', 'x'.repeat(PUSH_MAX))
    expect(bytesOf(JSON.stringify(huge))).toBeGreaterThan(PUSH_MAX)
    expect((await yui.send('POST', '/api/sync/push', { epoch, changes: [huge] })).status).toBe(400)
    expect((await pull(yui)).body.changes).toEqual([])
    expect((await yui.send('GET', '/api/sync/pull?after=-1')).status).toBe(400)
  })
  test('不认得的类别和项照存，以后的应用用得上', async () => {
    const yui = await joined(server, 'yui@example.com')
    const change = { collection: 'future_things', id: 'a', seq: 0, at: 5, record: { id: 'a', updatedAt: 5, deep: { list: [1, null, '字'] } } }
    await push(yui, change)
    expect((await pull(yui)).body.changes).toEqual([{ ...change, seq: 1 }])
  })
})

describe('从备份恢复以后', () => {
  test('数据库换了编号，或者设备知道的比服务器还多：要设备从头比', async () => {
    const yui = await joined(server, 'yui@example.com')
    await push(yui, note('a', '一'))
    expect((await pull(yui, 0, 'another')).body).toEqual({ problem: 'restart' })
    expect((await pull(yui, 9)).body).toEqual({ problem: 'restart' })
    expect((await yui.send('POST', '/api/sync/push', { epoch: 'another', changes: [note('b', '二')] })).body).toEqual({ problem: 'restart' })
    expect((await push(yui, note('b', '二', 7))).body).toEqual({ problem: 'restart' })
    expect((await pull(yui, 1, await epochOf(yui))).status).toBe(200)
  })
})

describe('通知', () => {
  /** 打开通知，一条一条地读 */
  async function listen(d: Device) {
    const reply = await server.app.request(`${URL_HERE}/api/sync/stream`, { headers: { cookie: [...d.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } })
    expect(reply.headers.get('content-type')).toContain('text/event-stream')
    const reader = (reply.body as ReadableStream<Uint8Array>).getReader()
    const next = async () => {
      const { done, value } = await reader.read()
      return done ? null : new TextDecoder().decode(value).trim()
    }
    return { next, stop: () => reader.cancel() }
  }
  test('连上就说现在是第几号，有变化马上说；别的账号的变化不说', async () => {
    const yui = await joined(server, 'yui@example.com')
    const other = await joined(server, 'other@example.com')
    const ear = await listen(yui)
    expect(await ear.next()).toBe('data: {"records":0,"rows":0,"files":0}')
    await push(other, note('x', '别人的'))
    await push(yui, note('a', '一'), note('b', '二'))
    expect(await ear.next()).toBe('data: {"records":2,"rows":0,"files":0}')
    await ear.stop()
  })
  test('让一台设备退出，它的通知马上断开', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const phone = await second(ipad, 'yui@example.com')
    const ear = await listen(phone)
    await ear.next()
    const { devices } = await ipad.account()
    await ipad.send('DELETE', `/api/account/devices/${devices.find((d) => !d.current)?.id}`)
    expect(await ear.next()).toBeNull()
    expect((await pull(phone)).body).toEqual({ problem: 'signedOut' })
  })
  test('一直没有变化时，隔一会儿说一声还在', async () => {
    const yui = await joined(server, 'yui@example.com')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const ear = await listen(yui)
    await ear.next()
    const beat = ear.next()
    await vi.advanceTimersByTimeAsync(26_000)
    expect(await beat).toBe(': still here')
    await ear.stop()
  })
})

test('精选书摘同档只授权一台，回读、重放、越权改计数均不增加用量，换账号独立', async () => {
  const first = await joined(server, 'quote@example.com')
  const other = await second(first, 'quote@example.com')
  const reserve = (d: Device, level = 2) => d.send('POST', '/api/sync/quotes/reserve', { bookId: 'rasho', max: 5, level })
  const both = await Promise.all([reserve(first), reserve(other)])
  expect(both.map((x) => x.body)).toEqual(
    expect.arrayContaining([
      { granted: true, high: 2, count: 1 },
      { granted: false, high: 2, count: 1 },
    ]),
  )
  expect((await reserve(first, 1)).body).toMatchObject({ granted: false, count: 1 })
  expect((await reserve(other, 4)).body).toMatchObject({ granted: true, count: 2 })
  const row = (await pull(first)).body.changes.find((x) => x.id === 'quote-budget/rasho')
  expect(row?.record?.values).toEqual({ high: 4, count: 2 })
  if (row) expect((await push(other, { ...row, record: null })).status).toBe(400)
  expect((await reserve(other, 6)).status).toBe(400)
  expect((await reserve(await joined(server, 'someone@example.com'))).body).toMatchObject({ granted: true, count: 1 })
})
