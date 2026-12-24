import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { CloudRow, FileSaved, FilesDropped, FilesPulled, RowsPulled, RowsPushed, ShelvesChanged } from '@yuibook/shared'
import { PART, partHashOf } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Device, joined, type Server, startServer } from '../testing/device.ts'
import { filesIn } from './files.ts'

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
const push = (d: Device, shelf: string, rows: CloudRow[], more = {}) => d.send('POST', '/api/rows/push', { epoch: epoch(), shelf, rows, ...more }) as Promise<Reply<RowsPushed>>
const pull = (d: Device, shelf: string, after = 0) => d.send('GET', `/api/rows?shelf=${encodeURIComponent(shelf)}&after=${after}&epoch=${epoch()}`) as Promise<Reply<RowsPulled>>

describe('一行一行的', () => {
  test('一格一格拉，别的格不会混进来；说得出哪几格有变化', async () => {
    const d = await joined(server, EMAIL)
    expect((await push(d, 'explains/a', [row('1', { n: 1 }), row('2', { n: 2 })])).body).toMatchObject({
      saved: [
        { key: '1', seq: 1 },
        { key: '2', seq: 2 },
      ],
      rows: [],
      last: 0,
      from: 0,
      to: 2,
    })
    await push(d, 'explains/b', [row('1', { n: 9 })])
    expect((await pull(d, 'explains/a')).body).toMatchObject({ rows: [{ key: '1', body: { n: 1 } }, { key: '2' }], seq: 2, more: false })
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
  test('删掉的留着一行；从来没有过的不用留', async () => {
    const d = await joined(server, EMAIL)
    await push(d, 'answers', [row('q', { n: 1 })])
    expect((await push(d, 'answers', [row('q', null, 1), row('没有过', null)])).body).toMatchObject({
      saved: [
        { key: 'q', seq: 2 },
        { key: '没有过', seq: 0 },
      ],
      to: 2,
    })
    expect((await pull(d, 'answers')).body.rows).toEqual([{ key: 'q', seq: 2, body: null }])
  })
  test('一格全部清掉，再放新的，一次做完', async () => {
    const d = await joined(server, EMAIL)
    await push(d, 'explains/a', [row('1', { n: 1 }), row('2', { n: 2 })])
    expect((await push(d, 'explains/a', [row('1', { n: 5 })], { clear: true })).body).toMatchObject({ saved: [{ key: '1' }], rows: [], last: 2 })
    const rows = (await pull(d, 'explains/a')).body.rows
    expect(rows.filter((r) => r.body)).toMatchObject([{ key: '1', body: { n: 5 } }])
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
    const drop = async (files: { path: string; seq: number }[]) => ((await d.send('POST', '/api/files/drop', { epoch: epoch(), files })) as Reply<FilesDropped>).body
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
      { path: '没有过', seq: 0 },
    ])
    expect((await list(d, 3)).files).toEqual([{ path: 'books/a/outline.json', seq: 4, file: null }])
    expect(onDisk()).toBe(2)
    server.files.sweep()
    expect(onDisk()).toBe(2)
    filesIn(server.db, join(server.data, 'files'), 1, () => Date.now() + 8 * 24 * 3600_000).sweep()
    // 只剩另一本书还在用的那一段
    expect(onDisk()).toBe(1)
    expect((await d.ask('GET', `/api/files/parts/${(b as Cut).parts[0]}`)).status).toBe(200)
    expect((await d.ask('GET', `/api/files/parts/${(a as Cut).parts[0]}`)).status).toBe(404)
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
    await d.send('POST', '/api/files/drop', { epoch: epoch(), files: [{ path: 'books/a/audio/1.mp3', seq: 1 }] })
    expect(await upload(d, 'books/a/audio/2.mp3', two)).toMatchObject({ state: 'saved' })
    expect((await d.send('GET', '/api/files/space')).body).toEqual({ used: PART - 5, limit: PART + 1000 })
    expect(onDisk()).toBe(1)
  })
  test('存在硬盘上的录音是原样的', async () => {
    const d = await joined(server, EMAIL)
    const file = await cut(words('不像录音，但是当录音存'), 'audio/mpeg')
    await upload(d, 'x', file)
    const [name] = readdirSync(join(server.data, 'files'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    expect(readFileSync(join(name?.parentPath ?? '', name?.name ?? ''), 'utf8')).toBe('不像录音，但是当录音存')
  })
})
