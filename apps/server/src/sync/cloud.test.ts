import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { CloudRow, FileSaved, FilesDropped, FilesPulled, RowsPulled, RowsPushed, ShelvesChanged } from '@yuibook/shared'
import { explainKey, PART, partHashOf, tokenHashOf } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Device, joined, type Server, startServer } from '../testing/device.ts'
import { filesIn, scheduleSweeps } from './files.ts'

let server: Server
beforeEach(async () => {
  server = await startServer()
})
afterEach(() => {
  vi.useRealTimers()
  server.close()
})
const EMAIL = 'yui@example.com'
type Reply<T> = { status: number; body: T & { problem?: string } }
const epoch = () => (server.db.prepare("SELECT value FROM facts WHERE name = 'epoch'").get() as { value: string }).value
const row = (key: string, body: Record<string, unknown> | null, seq = 0): CloudRow => ({ key, seq, body })
const explanation = (bookId: string, n: number) => {
  const s = { id: `c001-000${n}`, text: `第${n}句`, tokenHash: tokenHashOf([]) }
  return row(explainKey(bookId, 'ja', s), { bookId, native: 'ja', sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, n })
}
const push = (d: Device, shelf: string, rows: CloudRow[], more = {}) => d.send('POST', '/api/rows/push', { epoch: epoch(), shelf, rows, ...more }) as Promise<Reply<RowsPushed>>
const pull = (d: Device, shelf: string, after = 0) => d.send('GET', `/api/rows?shelf=${encodeURIComponent(shelf)}&after=${after}&epoch=${epoch()}`) as Promise<Reply<RowsPulled>>

describe('一行一行的', () => {
  test('解释的书、语言、句子、原文或分词指纹对不上时整批拒收，删除也核对书和键', async () => {
    const d = await joined(server, EMAIL)
    const good = explanation('a', 1)
    for (const change of [{ bookId: 'b' }, { native: 'en' }, { sentenceId: 'c001-0002' }, { text: '别的原文' }, { tokenHash: '0123456789abcdef' }]) {
      expect((await push(d, 'explains/a', [explanation('a', 2), row(good.key, { ...good.body, ...change })])).status).toBe(400)
    }
    expect((await push(d, 'explains/a', [row(good.key.slice(0, good.key.lastIndexOf('/')), good.body)])).status).toBe(400)
    expect((await push(d, 'explains/b', [row(good.key, null)])).status).toBe(400)
    expect((await pull(d, 'explains/a')).body.rows).toHaveLength(0)
    expect((await push(d, 'explains/a', [good])).status).toBe(200)
    expect((await push(d, 'explains/a', [row(good.key, null, 1)])).status).toBe(200)
  })
  test('一格一格拉，别的格不会混进来；说得出哪几格有变化', async () => {
    const d = await joined(server, EMAIL)
    const [first, second] = [explanation('a', 1), explanation('a', 2)]
    expect((await push(d, 'explains/a', [first, second])).body).toMatchObject({
      saved: [
        { key: first.key, seq: 1 },
        { key: second.key, seq: 2 },
      ],
      rows: [],
      last: 0,
      from: 0,
      to: 2,
    })
    await push(d, 'explains/b', [explanation('b', 9)])
    expect((await pull(d, 'explains/a')).body).toMatchObject({ rows: [{ key: first.key, body: { n: 1 } }, { key: second.key }], seq: 2, more: false })
    const changed = async (after: number) => ((await d.send('GET', `/api/rows/changed?after=${after}`)) as Reply<ShelvesChanged>).body
    expect(await changed(0)).toMatchObject({ shelves: ['explains/a', 'explains/b'], seq: 3 })
    expect(await changed(2)).toMatchObject({ shelves: ['explains/b'], seq: 3 })
    expect(await changed(3)).toMatchObject({ shelves: [], seq: 3 })
  })
  test('没有看过最新的就改，不收，把最新的给回去；一样的当作收到了', async () => {
    const d = await joined(server, EMAIL)
    await push(d, 'answers', [row('q', { text: '旧' })])
    await push(d, 'answers', [row('q', { text: '新' }, 1)])
    expect((await push(d, 'answers', [row('q', { text: '晚到的' }, 1)])).body).toMatchObject({ saved: [], rows: [{ key: 'q', seq: 2, body: { text: '新' } }] })
    expect((await push(d, 'answers', [row('q', { text: '新' }, 1)])).body).toMatchObject({ saved: [{ key: 'q', seq: 2 }], rows: [], from: 2, to: 2 })
  })
  test('即使恢复为空库，也保留设备提交的删除凭据', async () => {
    const d = await joined(server, EMAIL)
    await push(d, 'answers', [row('q', { n: 1 })])
    expect((await push(d, 'answers', [row('q', null, 1), row('没有过', null)])).body).toMatchObject({
      saved: [
        { key: 'q', seq: 2 },
        { key: '没有过', seq: 3 },
      ],
      to: 3,
    })
    expect((await pull(d, 'answers')).body.rows).toEqual([
      { key: 'q', seq: 2, body: null },
      { key: '没有过', seq: 3, body: null },
    ])
  })
  test('中文行和批量冲突按 UTF-8 切页，超过目标的第一行也完整可取', async () => {
    const d = await joined(server, EMAIL)
    const list = ['甲', '乙', '丙'].map((s, i) => row(s, { text: s.repeat(i === 0 ? 700000 : 400000) }))
    expect((await push(d, 'answers', list)).status).toBe(200)
    let seq = 0
    for (const item of list) {
      const page = (await pull(d, 'answers', seq)).body
      expect(page.rows.map((r) => r.key)).toEqual([item.key])
      expect(page.rows[0]?.body?.text === item.body?.text).toBe(true)
      seq = page.seq
    }
    const conflict = await push(
      d,
      'answers',
      list.map((r) => row(r.key, null)),
    )
    expect(conflict.body.rows.map((r) => r.key)).toEqual(['甲'])
    expect(conflict.body.saved).toEqual([])
  })
  test('拒绝没有版本条件的整格清空', async () => {
    const d = await joined(server, EMAIL)
    const [first, second] = [explanation('a', 1), explanation('a', 2)]
    await push(d, 'explains/a', [first, second])
    expect((await push(d, 'explains/a', [row(first.key, { ...first.body, n: 5 })], { clear: true })).status).toBe(400)
    const rows = (await pull(d, 'explains/a')).body.rows
    expect(rows.filter((r) => r.body)).toMatchObject([
      { key: first.key, body: { n: 1 } },
      { key: second.key, body: { n: 2 } },
    ])
    expect(rows).toHaveLength(2)
  })
  test('很多行分几次给；别的账号看不到；备份恢复过要从头来', async () => {
    const d = await joined(server, EMAIL)
    for (let i = 0; i < 6; i++)
      await push(
        d,
        'usage',
        Array.from({ length: 200 }, (_, n) => row(`${i}-${n}`, { n })),
      )
    const first = (await pull(d, 'usage')).body
    expect([first.rows.length, first.more]).toEqual([1000, true])
    expect((await pull(d, 'usage', first.seq)).body.rows).toHaveLength(200)
    const other = await joined(server, 'other@example.com')
    expect((await pull(other, 'usage')).body.rows).toEqual([])
    expect((await d.send('GET', '/api/rows?shelf=usage&after=0&epoch=old')).body.problem).toBe('restart')
    expect((await d.send('GET', '/api/rows?shelf=usage&after=9999')).body.problem).toBe('restart')
    expect((await new Device(server).send('GET', '/api/rows?shelf=usage&after=0')).status).toBe(401)
  })
})

/** 一个文件的内容，切好、算好指纹 */
async function cut(bytes: Uint8Array<ArrayBuffer>, type: string) {
  const pieces = Array.from({ length: Math.ceil(bytes.length / PART) }, (_, n) => bytes.slice(n * PART, (n + 1) * PART))
  return { size: bytes.length, type, parts: await Promise.all(pieces.map(partHashOf)), pieces }
}
type Cut = Awaited<ReturnType<typeof cut>>
const words = (text: string) => new TextEncoder().encode(text)
const save = async (d: Device, path: string, { pieces: _, ...file }: Cut, seq = 0) => (await d.send('POST', '/api/files/save', { epoch: epoch(), path, seq, ...file })) as Reply<FileSaved>
const put = (d: Device, hash: string, bytes: Uint8Array<ArrayBuffer>, type = 'application/octet-stream') => d.ask('PUT', `/api/files/parts/${hash}`, bytes, { 'content-type': type })
/** 和应用一样：先交清单，缺哪几段传哪几段，再交一次 */
async function upload(d: Device, path: string, file: Cut, seq = 0) {
  const first = (await save(d, path, file, seq)).body
  if (first.state !== 'missing') return first
  for (const hash of first.parts) expect((await put(d, hash, file.pieces[file.parts.indexOf(hash)] as Uint8Array<ArrayBuffer>)).status).toBe(204)
  return (await save(d, path, file, seq)).body
}
const list = async (d: Device, after = 0) => ((await d.send('GET', `/api/files?after=${after}`)) as Reply<FilesPulled>).body
const onDisk = () => (readdirSync(join(server.data, 'files'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()) ?? []).length

describe('文件', () => {
  test('旧网页删除无效，声音说明换好以前保留旧文件', async () => {
    const d = await joined(server, EMAIL)
    const path = 'books/a/speech/1.mp3'
    await upload(d, path, await cut(words('a'), 'audio/mpeg'))
    const body = { epoch: epoch(), files: [{ path, seq: 1 }] }
    const drop = () => d.send('POST', '/api/files/drop', { ...body, protocol: 2 })
    expect((await d.send('POST', '/api/files/drop', body)).status).toBe(400)
    expect((await push(d, 'sounds/a', [{ key: 'one', seq: 0, body: { file: path } }])).status).toBe(200)
    const delayed = await push(d, 'sounds/a', [{ key: 'one', seq: 1, body: { file: 'not-yet.mp3' } }])
    expect(delayed.body.deferred).toEqual(['one'])
    expect((await pull(d, 'sounds/a')).body.rows[0]?.body?.file).toBe(path)
    expect((await drop()).body.inUse).toEqual([path])
    expect((await list(d)).files[0]?.file).toBeTruthy()
    await push(d, 'sounds/a', [{ key: 'one', seq: 1, body: null }])
    expect((await drop()).body.dropped).toHaveLength(1)
  })
  test('先说缺哪几段，传好再交就存下了；另一台拿得到一样的内容', async () => {
    const d = await joined(server, EMAIL)
    const text = await cut(words('{"text":"雨"}'.repeat(300)), 'application/json')
    const hash = text.parts[0] as string
    expect((await save(d, 'books/a/text/c1.json', text)).body).toEqual({ state: 'missing', parts: [hash] })
    expect((await put(d, hash, new Uint8Array(gzipSync(text.pieces[0] as Uint8Array)), 'application/gzip')).status).toBe(204)
    expect((await save(d, 'books/a/text/c1.json', text)).body).toEqual({ state: 'saved', seq: 1, from: 0 })
    const { pieces: _, ...plain } = text
    expect((await list(d)).files).toEqual([{ path: 'books/a/text/c1.json', seq: 1, file: plain }])
    const got = await d.ask('GET', `/api/files/parts/${hash}`)
    // 存的是压过的，浏览器自己会解开
    expect(got.headers.get('content-encoding')).toBe('gzip')
    expect(Number(((await d.send('GET', '/api/files/space')).body as { used: number }).used)).toBeLessThan(text.size / 5)
  })
  test('大文件断了，只传没有的；一样的内容不再传', async () => {
    const d = await joined(server, EMAIL)
    const big = new Uint8Array(PART * 2 + 100).map((_, i) => (i * 7 + (i >> 12) + (i >> 21)) & 255)
    const audio = await cut(big, 'audio/mp4')
    expect((await save(d, 'books/a/audio/x.m4b', audio)).body).toMatchObject({ state: 'missing', parts: audio.parts })
    await put(d, audio.parts[0] as string, audio.pieces[0] as Uint8Array<ArrayBuffer>)
    expect((await save(d, 'books/a/audio/x.m4b', audio)).body).toMatchObject({ state: 'missing', parts: audio.parts.slice(1) })
    expect(await upload(d, 'books/a/audio/x.m4b', audio)).toMatchObject({ state: 'saved', seq: 1 })
    expect(await upload(d, 'books/b/audio/y.m4b', audio)).toMatchObject({ state: 'saved', seq: 2 })
    expect(onDisk()).toBe(3)
  })
  test('录音能只要中间一截，跨过两段也对；文字不能从这里取', async () => {
    const d = await joined(server, EMAIL)
    const id = (await d.account()).id
    const big = new Uint8Array(PART + 5000).map((_, i) => (i * 31 + (i >> 10)) & 255)
    await upload(d, 'books/a/audio/x.m4b', await cut(big, 'audio/mp4'))
    await upload(d, 'books/a/outline.json', await cut(words('{}'), 'application/json'))
    const listen = (range?: string, seq = 1, account = id) => d.ask('GET', `/api/files/listen/${account}/${seq}`, undefined, range ? { range } : {})
    const some = await listen(`bytes=${PART - 10}-${PART + 9}`)
    expect([some.status, some.headers.get('content-range'), some.headers.get('content-length')]).toEqual([206, `bytes ${PART - 10}-${PART + 9}/${big.length}`, '20'])
    expect(new Uint8Array(await some.arrayBuffer())).toEqual(big.slice(PART - 10, PART + 10))
    const whole = await listen()
    expect(whole.status).toBe(200)
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(big)
    expect(new Uint8Array(await (await listen('bytes=-3')).arrayBuffer())).toEqual(big.slice(-3))
    expect((await listen(`bytes=${big.length}-`)).status).toBe(416)
    expect((await listen(undefined, 2)).status).toBe(404)
    expect((await listen(undefined, 1, 'someone')).status).toBe(409)
  })
  test('别的设备先换了的不盖掉；删掉以后没有人用的段才清掉', async () => {
    const d = await joined(server, EMAIL)
    const [a, b, c] = await Promise.all(['一', '二', '三'].map((t) => cut(words(t), 'application/json')))
    await upload(d, 'books/a/outline.json', a as Cut)
    await upload(d, 'books/a/outline.json', b as Cut, 1)
    expect((await save(d, 'books/a/outline.json', c as Cut, 1)).body).toMatchObject({ state: 'other', file: { seq: 2, file: { parts: (b as Cut).parts } } })
    await upload(d, 'books/b/outline.json', b as Cut)
    const drop = async (files: { path: string; seq: number }[]) => ((await d.send('POST', '/api/files/drop', { protocol: 2, epoch: epoch(), files })) as Reply<FilesDropped>).body
    expect((await drop([{ path: 'books/a/outline.json', seq: 1 }])).dropped).toEqual([])
    expect(
      (
        await drop([
          { path: 'books/a/outline.json', seq: 2 },
          { path: '没有过', seq: 0 },
        ])
      ).dropped,
    ).toEqual([
      { path: 'books/a/outline.json', seq: 4 },
      { path: '没有过', seq: 5 },
    ])
    expect((await list(d, 3)).files).toEqual([
      { path: 'books/a/outline.json', seq: 4, file: null },
      { path: '没有过', seq: 5, file: null },
    ])
    expect(onDisk()).toBe(2)
    server.files.sweep()
    expect(onDisk()).toBe(2)
    filesIn(server.db, join(server.data, 'files'), 1, () => Date.now() + 8 * 24 * 3600_000).sweep()
    // 只剩另一本书还在用的那一段
    expect(onDisk()).toBe(1)
    expect((await d.ask('GET', `/api/files/parts/${(b as Cut).parts[0]}`)).status).toBe(200)
    expect((await d.ask('GET', `/api/files/parts/${(a as Cut).parts[0]}`)).status).toBe(404)
  })
  test('清理前再次核对实际引用，修复误记成空闲的段', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    await upload(d, 'x', file)
    server.db.exec('UPDATE parts SET free_since = 0')
    server.files.sweep()
    expect((await d.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(200)
    expect((await d.send('GET', '/api/files/space')).body.used).toBe(file.size)
  })
  test.each(['定时', '腾空间'])('%s清理时一个段出错，其他段照常清理，重试只处理剩下的', async (kind) => {
    server.close()
    server = await startServer(undefined, 10)
    const d = await joined(server, EMAIL)
    const files = await Promise.all(['一', '二', '三'].map((name) => cut(words(name), 'text/plain')))
    for (const f of files) await put(d, f.parts[0] as string, f.pieces[0] as Uint8Array<ArrayBuffer>)
    server.db.exec("UPDATE parts SET free_since = rowid, reserved_until=0; CREATE TEMP TRIGGER failSecond BEFORE DELETE ON parts WHEN OLD.rowid = 2 BEGIN SELECT RAISE(ABORT, 'failed'); END")
    const left = () => server.db.prepare('SELECT hash FROM parts').all()
    const next = await cut(words('四'), 'text/plain')
    const { id } = await d.account()
    const clean = kind === '定时' ? server.files.sweep : () => server.files.save(id, { epoch: epoch(), seq: 0, path: 'x', ...next })
    expect(clean).toThrow()
    expect(left()).toEqual([{ hash: files[1]?.parts[0] }])
    expect(onDisk()).toBe(1)
    server.db.exec('DROP TRIGGER failSecond')
    server.files.sweep()
    expect(left()).toEqual([])
    expect(onDisk()).toBe(0)
  })
  test('每日清理出错后服务继续运行，一小时后重试，停止后不再调度', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hour = 3600_000
    let calls = 0
    try {
      const stop = scheduleSweeps(() => {
        if (++calls === 1) throw Object.assign(new Error('secret path'), { code: 'EIO' })
      })
      await vi.advanceTimersByTimeAsync(24 * hour)
      expect(calls).toBe(1)
      expect(log).toHaveBeenCalledWith('files.sweep', 'EIO')
      expect((await server.app.request('/api/health')).status).toBe(200)
      await vi.advanceTimersByTimeAsync(hour)
      expect(calls).toBe(2)
      await vi.advanceTimersByTimeAsync(24 * hour)
      expect(calls).toBe(3)
      stop()
      await vi.advanceTimersByTimeAsync(24 * hour)
      expect(calls).toBe(3)
    } finally {
      log.mockRestore()
    }
  })
  test('服务器上的一段丢了，再交一次会要回来', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    await upload(d, 'x', file)
    const folder = join(server.data, 'files')
    rmSync(folder, { recursive: true })
    expect((await d.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(404)
    expect((await save(d, 'x', file, 1)).body).toEqual({ state: 'missing', parts: file.parts })
    expect(await upload(d, 'x', file)).toEqual({ state: 'saved', seq: 1, from: 1 })
    expect((await d.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(200)
  })
  test('恢复后补传的段还在用，清理一周前的空闲段也不会删掉', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    await upload(d, 'x', file)
    // 恢复的清单还在，但少了一段的元数据和引用。
    server.db.exec('DELETE FROM parts; DELETE FROM file_parts')
    expect(await upload(d, 'x', file, 1)).toEqual({ state: 'saved', seq: 1, from: 1 })
    const later = filesIn(server.db, join(server.data, 'files'), 1024 ** 3, () => Date.now() + 8 * 24 * 3600_000)
    later.sweep()
    expect((await d.send('GET', '/api/files/space')).body.used).toBe(file.size)
    const got = await d.ask('GET', `/api/files/parts/${file.parts[0]}`)
    expect(await got.text()).toBe('雨')
    // 同一段又给另一份文件用过，删掉另一份也不能误删它。
    await upload(d, 'y', file)
    await d.send('POST', '/api/files/drop', { protocol: 2, epoch: epoch(), files: [{ path: 'y', seq: 2 }] })
    later.sweep()
    expect((await d.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(200)
  })
  test('补传完但还没有重交清单就断开，已有引用的段也不会被当成空闲', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    await upload(d, 'x', file)
    server.db.exec('DELETE FROM parts')
    await put(d, file.parts[0] as string, file.pieces[0] as Uint8Array<ArrayBuffer>)
    filesIn(server.db, join(server.data, 'files'), 1024 ** 3, () => Date.now() + 8 * 24 * 3600_000).sweep()
    expect((await d.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(200)
  })
  test('文件还在但无法读取时报告服务端错误，日志不泄露文件路径', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    await upload(d, 'x', file)
    const hash = file.parts[0] as string
    const place = join(server.data, 'files', (await d.account()).id, hash.slice(0, 2), hash)
    rmSync(place)
    mkdirSync(place)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const reply = await d.send('GET', `/api/files/parts/${hash}`)
      expect([reply.status, reply.body]).toEqual([500, { problem: 'broken' }])
      expect(logged).toHaveBeenCalledWith('GET /api/files/parts/:hash', expect.stringMatching(/^E[A-Z]+$/))
      expect(JSON.stringify(logged.mock.calls)).not.toContain(hash)
    } finally {
      logged.mockRestore()
    }
  })
  test('内容和指纹对不上、比说好的大、解开以后太大，都不要', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('雨'), 'application/json')
    const hash = file.parts[0] as string
    expect((await put(d, hash, words('雪'))).status).toBe(400)
    expect((await put(d, '..%2F..%2Fx', words('雨'))).status).toBe(400)
    const bomb = new Uint8Array(PART * 3)
    expect((await put(d, await partHashOf(bomb), new Uint8Array(gzipSync(bomb)), 'application/gzip')).status).toBe(400)
    expect((await put(d, hash, new Uint8Array(PART + 5000))).status).toBe(400)
    expect((await save(d, 'x', { ...file, size: PART + 1 })).status).toBe(400)
    await put(d, hash, words('雨'))
    expect((await save(d, 'x', { ...file, size: 1 })).status).toBe(400)
  })
  test('别人传过的，自己没有传就取不到', async () => {
    const yui = await joined(server, EMAIL)
    const other = await joined(server, 'other@example.com')
    const file = await cut(words('雨'), 'application/json')
    await upload(yui, 'x', file)
    expect((await other.ask('GET', `/api/files/parts/${file.parts[0]}`)).status).toBe(404)
    expect((await save(other, 'x', file)).body).toMatchObject({ state: 'missing' })
    expect((await list(other)).files).toEqual([])
  })
  test('等长坏段可用正确内容补回，共享它的两份文件都能读', async () => {
    const d = await joined(server, EMAIL)
    const f = await cut(words('文件内容'), 'text/plain')
    const { id } = await d.account()
    const hash = f.parts[0] as string
    await upload(d, 'a', f)
    await upload(d, 'b', f)
    writeFileSync(join(server.data, 'files', id, hash.slice(0, 2), hash), new Uint8Array(f.size))
    expect((await save(d, 'a', f)).body).toMatchObject({ state: 'missing', parts: [hash] })
    await put(d, hash, f.pieces[0] as Uint8Array<ArrayBuffer>)
    for (const path of ['a', 'b']) expect((await server.files.whole(id, path))?.toString()).toBe('文件内容')
  })
  test('整书删除核对两个版本，中断全部回滚，旧上传不能让书回来', async () => {
    const d = await joined(server, EMAIL)
    const { id } = await d.account()
    const f = await cut(words('文字'), 'text/plain')
    const path = 'books/b/text/c001.json'
    await upload(d, path, f)
    await push(d, 'explains/b', [explanation('b', 1)])
    server.db.prepare("INSERT INTO records(account,collection,id,seq,at,body) VALUES(?,'books','b',1,1,?)").run(id, JSON.stringify({ removedAt: 1 }))
    const erase = (files = 1) => d.send('POST', '/api/files/erase-book', { epoch: epoch(), book: 'b', files, rows: 1 })
    expect((await erase(0)).status).toBe(409)
    expect((await d.send('POST', '/api/files/drop', { epoch: epoch(), files: [{ path, seq: 1 }] })).status).toBe(400)
    server.db.exec("CREATE TRIGGER interrupt BEFORE UPDATE ON rows BEGIN SELECT RAISE(ABORT,'fault'); END")
    expect((await erase()).status).toBe(500)
    expect(server.files.one(id, path)?.file).toBeTruthy()
    server.db.exec('DROP TRIGGER interrupt')
    expect((await erase()).status).toBe(204)
    expect((await erase()).status).toBe(204)
    expect((await save(d, path, f)).status).toBe(404)
    expect((await push(d, 'explains/b', [explanation('b', 2)])).status).toBe(404)
    expect(server.files.one(id, path)?.file).toBeNull()
  })
  test('压缩后放得下的 JSON 和在传的新段按实际空间保留', async () => {
    server.close()
    server = await startServer(undefined, 80)
    const d = await joined(server, EMAIL)
    const f = await cut(words('a'.repeat(1000)), 'application/json')
    expect((await save(d, 'a', f)).body).toMatchObject({ state: 'missing' })
    const hash = f.parts[0] as string
    expect((await put(d, hash, new Uint8Array(gzipSync(f.pieces[0] as Uint8Array)), 'application/gzip')).status).toBe(204)
    expect((await save(d, 'b', await cut(words('z'.repeat(75)), 'audio/mp3'))).status).toBe(413)
    expect((await save(d, 'a', f)).body).toMatchObject({ state: 'saved' })
  })
  test('满了就说满了，还没开始传就知道；删掉一些又放得下，先清没有人用的', async () => {
    server.close()
    server = await startServer(undefined, PART + 1000)
    const d = await joined(server, EMAIL)
    const noise = (size: number, by: number) => new Uint8Array(size).map((_, i) => (i * by + (i >> 9)) & 255)
    const one = await cut(noise(PART, 3), 'audio/mpeg')
    await upload(d, 'books/a/audio/1.mp3', one)
    const two = await cut(noise(PART - 5, 5), 'audio/mpeg')
    const no = await save(d, 'books/a/audio/2.mp3', two)
    expect([no.status, no.body.problem]).toEqual([413, 'full'])
    await d.send('POST', '/api/files/drop', { protocol: 2, epoch: epoch(), files: [{ path: 'books/a/audio/1.mp3', seq: 1 }] })
    expect(await upload(d, 'books/a/audio/2.mp3', two)).toMatchObject({ state: 'saved' })
    expect((await d.send('GET', '/api/files/space')).body).toEqual({ used: PART - 5, limit: PART + 1000 })
    expect(onDisk()).toBe(1)
  })
  test('两份文件同时传，预先都放得下，存完也不能超过账号上限', async () => {
    server.close()
    server = await startServer(undefined, 100)
    const d = await joined(server, EMAIL)
    const { id } = await d.account()
    const files = await Promise.all([1, 2].map((n) => cut(new Uint8Array(80).fill(n), 'audio/mpeg')))
    for (const [i, f] of files.entries()) expect((await save(d, String(i), f)).body.state).toBe('missing')
    const results = await Promise.allSettled(files.map((f) => server.files.putPart(id, f.parts[0] as string, f.pieces[0] as Uint8Array<ArrayBuffer>, false)))
    const winner = results.findIndex((r) => r.status === 'fulfilled')
    expect(results.filter((r) => r.status === 'rejected')).toMatchObject([{ reason: { problem: 'full' } }])
    expect((await save(d, String(winner), files[winner] as Cut)).body.state).toBe('saved')
    expect((await save(d, String(1 - winner), files[1 - winner] as Cut)).status).toBe(413)
    expect(server.files.space(id)).toEqual({ used: 80, limit: 100 })
    expect(onDisk()).toBe(1)
  })
  test('空间刚好够时重复传同一段和补传缺失文件都不重复计费', async () => {
    server.close()
    server = await startServer(undefined, 100)
    const d = await joined(server, EMAIL)
    const { id } = await d.account()
    const f = await cut(new Uint8Array(100).fill(1), 'audio/mpeg')
    const send = () => server.files.putPart(id, f.parts[0] as string, f.pieces[0] as Uint8Array<ArrayBuffer>, false)
    await Promise.all([send(), send()])
    expect((await save(d, 'a', f)).body.state).toBe('saved')
    expect(onDisk()).toBe(1)
    const [stored] = readdirSync(join(server.data, 'files'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    if (!stored) throw new Error('文件没有写入')
    rmSync(join(stored.parentPath, stored.name))
    expect(await upload(d, 'a', f, 1)).toEqual({ state: 'saved', seq: 1, from: 1 })
    expect(server.files.space(id)).toEqual({ used: 100, limit: 100 })
  })
  test('存在硬盘上的录音是原样的', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('不像录音，但是当录音存'), 'audio/mpeg')
    await upload(d, 'x', file)
    const [name] = readdirSync(join(server.data, 'files'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    expect(readFileSync(join(name?.parentPath ?? '', name?.name ?? ''), 'utf8')).toBe('不像录音，但是当录音存')
  })
})
