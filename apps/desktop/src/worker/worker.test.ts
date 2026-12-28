import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { DesktopAiBatch, DesktopAiState } from '../main/shared.ts'

/** 磁盘满：写到名字对得上的文件时报错 */
const disk = vi.hoisted(() => ({ full: null as RegExp | null }))
vi.mock('../main/disk.ts', async (load) => {
  const real = await load<typeof import('../main/disk.ts')>()
  return {
    ...real,
    writeWhole(path: string, data: string | Uint8Array) {
      if (disk.full?.test(path)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
      real.writeWhole(path, data)
    },
  }
})
const { createBatches, neverSent } = await import('./batches.ts')
const { clear, createStage, markCache, measure } = await import('./cache.ts')
const { sha256, shelf } = await import('./store.ts')
const { createTransfers, readSlice } = await import('./transfers.ts')

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yuibook-unit-'))
  disk.full = null
})
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 5000, interval: 5 })

const chat = (n: number, over: Partial<DesktopAiBatch> = {}): DesktopAiBatch => ({
  space: 's1',
  jobId: 'explain/b/c001',
  kind: 'explain',
  bookId: 'b',
  title: '雨の本',
  concurrency: 2,
  inputDigest: 'digest-1',
  items: Array.from({ length: n }, (_, i) => ({ itemId: `i${i}`, service: 'openrouter' as const, operation: 'chat' as const, body: `q${i}` })),
  ...over,
})
/** 一家假的 AI：记下每个问题被问了几次 */
function provider() {
  const asked: string[] = []
  const state = { reply: async (q: string): Promise<Response> => new Response(`a:${q}`, { headers: { 'x-generation-id': `gen-${q}` } }), revision: 1 as number | null }
  const open = (over: Partial<Parameters<typeof createBatches>[0]> = {}) =>
    createBatches({
      root,
      send: async (_, init) => {
        const q = Buffer.from(init.body as Buffer).toString()
        asked.push(q)
        return state.reply(q)
      },
      key: async () => (state.revision === null ? null : { value: 'fake', revision: state.revision }),
      staged: (_, handle) => join(root, 'staged', handle),
      tell: () => undefined,
      retries: [1, 1],
      waits: [5],
      free: () => 1e12,
      ...over,
    })
  return { asked, state, open }
}
const refused = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('net::ERR_CONNECTION_REFUSED')) })

test('回答先完整存好才算完成；重开后已经付过钱的不再问，收走以后才删', async () => {
  const { asked, open } = provider()
  const one = open()
  one.enter('s1')
  await one.add(chat(5))
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
  expect(asked).toHaveLength(5)
  const two = open()
  two.enter('s1')
  expect(two.list('s1', true)).toMatchObject([{ status: 'done', done: 5, total: 5, inputDigest: 'digest-1' }])
  expect(two.result('s1', 'explain/b/c001', 'i3')).toMatchObject({ ready: true, text: 'a:q3', id: 'gen-q3' })
  // 内容变过的不能顶着同一个编号
  await expect(two.add(chat(5, { inputDigest: 'digest-2' }))).rejects.toThrow('jobs.changed')
  await two.add(chat(5))
  await two.idle()
  expect(asked).toHaveLength(5)
  expect(two.ack('s1', 'explain/b/c001')).toBe(true)
  expect(two.list('s1', false)).toEqual([])
})

test('发出去以后断掉，不知道算没算钱：不自动再发，说明原因；人再交一次才重发，其余的不重做', async () => {
  const { asked, state, open } = provider()
  const reply = state.reply
  state.reply = async (q) => (q === 'q1' ? Promise.reject(new TypeError('net::ERR_CONNECTION_RESET')) : reply(q))
  const one = open()
  one.enter('s1')
  await one.add(chat(3))
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'failed')
  expect(one.status('s1', 'explain/b/c001')).toMatchObject({ errorReason: 'uncertain', done: 2 })
  // 进程死在半路的也一样：重开只看磁盘上的记号
  const two = open()
  two.enter('s1')
  await two.idle()
  two.wake()
  expect(asked.filter((q) => q === 'q1')).toHaveLength(1)
  state.reply = reply
  await two.add(chat(3))
  await until(() => two.status('s1', 'explain/b/c001')?.status === 'done')
  expect(asked.toSorted()).toEqual(['q0', 'q1', 'q1', 'q2'])
})

test('连都没有连上的可以放心再发；网络回来以后自己接着做', async () => {
  const { state, open } = provider()
  const reply = state.reply
  state.reply = async () => Promise.reject(refused())
  const one = open()
  one.enter('s1')
  await one.add(chat(2))
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'waiting_network')
  state.reply = reply
  one.wake()
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
  expect(neverSent(refused())).toBe(true)
  expect(neverSent(new TypeError('net::ERR_CONNECTION_CLOSED'))).toBe(false)
})

test('付过钱却存不下：留着一直试，不再发新的；有空间了补存，不重新问', async () => {
  const { asked, open } = provider()
  disk.full = /\.out$/
  const one = open()
  one.enter('s1')
  await one.add(chat(4, { concurrency: 1 }))
  await until(() => one.status('s1', 'explain/b/c001')?.errorReason === 'storage')
  await new Promise((r) => setTimeout(r, 40))
  expect(asked).toEqual(['q0'])
  expect(one.flying()).toBe(1)
  disk.full = null
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
  expect(asked).toEqual(['q0', 'q1', 'q2', 'q3'])
})

test('空间不够就先不发', async () => {
  const { asked, open } = provider()
  let free = 1000
  const one = open({ free: () => free })
  one.enter('s1')
  await one.add(chat(1))
  await until(() => one.status('s1', 'explain/b/c001')?.errorReason === 'storage')
  expect(asked).toEqual([])
  free = 1e12
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
})

test('人停下的不会自己接着做，重开也不会；停收和换账号不算人停下', async () => {
  const { asked, state, open } = provider()
  const reply = state.reply
  let go = (): void => undefined
  state.reply = async (q) => {
    await new Promise<void>((resolve) => {
      go = resolve
    })
    return reply(q)
  }
  const one = open()
  one.enter('s1')
  await one.add(chat(3, { concurrency: 1 }))
  await until(() => asked.length === 1)
  one.pause('s1', 'explain/b/c001')
  go()
  await one.idle()
  // 在途的那一句照样存下
  expect(one.status('s1', 'explain/b/c001')).toMatchObject({ status: 'paused_user', done: 1 })
  const two = open()
  two.enter('s1')
  two.wake()
  two.hold(true)
  two.hold(false)
  await two.idle()
  expect(asked).toHaveLength(1)
  state.reply = reply
  // 换到别的账号：这一套不动
  two.resume('s1', 'explain/b/c001')
  two.enter('s2')
  await two.idle()
  const before = asked.length
  await new Promise((r) => setTimeout(r, 20))
  expect(asked).toHaveLength(before)
  two.enter('s1')
  await until(() => two.status('s1', 'explain/b/c001')?.status === 'done')
  expect(new Set(asked).size).toBe(asked.length)
})

test('停收：等在途的收完，剩下的记成“可以接着做”，放开后自己接着做', async () => {
  const { asked, state, open } = provider()
  const reply = state.reply
  state.reply = async (q) => {
    await new Promise((r) => setTimeout(r, 10))
    return reply(q)
  }
  const one = open()
  one.enter('s1')
  await one.add(chat(6, { concurrency: 1 }))
  await until(() => asked.length === 2)
  one.hold(true)
  await one.idle()
  expect(one.status('s1', 'explain/b/c001')).toMatchObject({ status: 'paused_timeout', done: 2 })
  one.hold(false)
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
  expect(asked).toHaveLength(6)
})

test.each([
  ['密钥换过', 1, 2, 'auth'],
  ['密钥没有了', 1, null, 'auth'],
] as const)('%s：不拿新密钥接着花钱', async (_, first, then, reason) => {
  const { asked, state, open } = provider()
  state.revision = first
  const one = open()
  await one.add(chat(2))
  state.revision = then
  one.enter('s1')
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'failed')
  expect(one.status('s1', 'explain/b/c001')?.errorReason).toBe(reason)
  expect(asked).toEqual([])
})

test.each([
  [401, '', 'failed', 'auth'],
  [402, '', 'failed', 'balance'],
  [402, 'openrouter_in_flight_budget', 'waiting_network', 'busy'],
  [429, '', 'waiting_network', 'busy'],
  [503, '', 'waiting_network', 'busy'],
  [400, 'bad', 'failed', 'items'],
] as const)('服务回答 %s %s：%s，原因是 %s', async (status, body, state: DesktopAiState, reason) => {
  const fake = provider()
  fake.state.reply = async () => new Response(body, { status })
  const one = fake.open({ waits: [60_000] })
  one.enter('s1')
  await one.add(chat(1))
  await until(() => one.status('s1', 'explain/b/c001')?.status === state)
  expect(one.status('s1', 'explain/b/c001')?.errorReason).toBe(reason)
  if (status === 400) expect(one.result('s1', 'explain/b/c001', 'i0')).toMatchObject({ failed: true, error: expect.stringContaining('"httpStatus":400') })
  one.cancel('s1', 'explain/b/c001')
})

test('录音片段从暂存搬进来；不认识的接口、重复的编号、没有的密钥都不收', async () => {
  const { asked, state, open } = provider()
  mkdirSync(join(root, 'staged'))
  writeFileSync(join(root, 'staged', 'piece'), 'sound')
  const one = open()
  one.enter('s1')
  await one.add(chat(0, { kind: 'align', items: [{ itemId: 'a', service: 'deepgram', operation: 'listen', query: 'model=nova-3', stagedBodyHandle: 'piece', contentType: 'audio/flac' }] }))
  await until(() => one.status('s1', 'explain/b/c001')?.status === 'done')
  expect(asked).toEqual(['sound'])
  expect(existsSync(join(root, 'staged', 'piece'))).toBe(false)
  one.drop('s1', 'explain/b/c001')
  await expect(one.add(chat(0, { items: [{ itemId: 'a', service: 'deepgram', operation: 'chat', body: '' }] }))).rejects.toThrow('jobs.endpoint')
  await expect(one.add(chat(0, { items: [...chat(1).items, ...chat(1).items] }))).rejects.toThrow('jobs.input')
  await expect(one.add(chat(0, { items: [{ itemId: 'a', service: 'openrouter', operation: 'chat', stagedBodyHandle: 'none' }] }))).rejects.toThrow('files.missing')
  state.revision = null
  await expect(one.add(chat(1))).rejects.toThrow('openrouter.key')
})

test('认不出的清单留着不动，也不放进别人的空间', () => {
  const rows = shelf<{ space: string; jobId: string }>(root, 'ai')
  rows.save({ space: 's1', jobId: 'a' })
  writeFileSync(join(rows.folder('s1', 'a'), 'job.json'), '{"space":"s2"')
  const again = shelf<{ space: string; jobId: string }>(root, 'ai')
  expect(again.list('s1')).toEqual([])
  expect(existsSync(join(rows.folder('s1', 'a'), 'job.json'))).toBe(true)
  expect(again.load('../evil', 'a')).toBeNull()
  expect(again.folder('../evil', '../../x').startsWith(join(root, 'none', 'ai'))).toBe(true)
})

const PART = 4
const SERVER = 'https://sync.example.com'
/** 一台假的同步服务器，只做传文件的部分 */
function sync() {
  const parts = new Map<string, Uint8Array>()
  const seen: string[] = []
  const state = { fail: null as null | ((path: string, method: string) => Response | Error | null), login: { account: 'me', value: 'token', revision: 1 } as { account: string; value: string; revision: number } | null, other: false }
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    const path = url.slice(SERVER.length)
    const failed = state.fail?.(path, init.method ?? '')
    if (failed instanceof Error) throw failed
    if (failed) return failed
    seen.push(`${init.method} ${path}`)
    if (path === '/api/files/save') {
      const asked = JSON.parse(init.body as string) as { parts: string[] }
      if (state.other) return Response.json({ state: 'other', seq: 9 })
      const missing = [...new Set(asked.parts)].filter((p) => !parts.has(p))
      return Response.json(missing.length ? { state: 'missing', parts: missing } : { state: 'saved', seq: 7, from: 3, epoch: 'e2' })
    }
    const hash = path.split('/').at(-1) ?? ''
    if (init.method === 'PUT') {
      parts.set(hash, new Uint8Array(init.body as Uint8Array))
      return new Response(null, { status: 204 })
    }
    return new Response((parts.get(hash) ?? new Uint8Array(0)) as Uint8Array<ArrayBuffer>)
  }
  const cache = join(root, 'cache')
  const open = () => createTransfers({ root: join(root, 'jobs'), cache: () => cache, send, login: async () => state.login, tell: () => undefined, partSize: PART, waits: [5] })
  return { parts, seen, state, open, cache }
}
const cut = (text: string) => {
  const bytes = Buffer.from(text)
  return Array.from({ length: Math.ceil(bytes.length / PART) }, (_, i) => new Uint8Array(bytes.subarray(i * PART, (i + 1) * PART)))
}
const job = (text: string, direction: 'download' | 'upload') => ({
  space: 's1',
  server: SERVER,
  jobId: `${direction}/b/sound`,
  bookId: 'b',
  handle: 'h',
  remotePath: 'books/b/sound.m4b',
  totalBytes: Buffer.byteLength(text),
  title: '雨の本',
  inputDigest: 'd',
  epoch: 'e1',
  seq: 3,
  direction,
  ...(direction === 'download' && { parts: cut(text).map(sha256) }),
})

test('取文件：摘要对不上的不收，断了以后只补没有的；重开接着取，拼好以后内容一样', async () => {
  const text = 'abcdefghijklmnopqr'
  const fake = sync()
  for (const piece of cut(text)) fake.parts.set(sha256(piece), piece)
  const bad = sha256(cut(text)[2] as Uint8Array)
  fake.parts.set(bad, Buffer.from('evil'))
  const one = fake.open()
  one.enter('s1')
  await one.add(job(text, 'download'))
  await until(() => one.status('s1', 'download/b/sound')?.errorCode === 'checksum')
  expect(one.status('s1', 'download/b/sound')).toMatchObject({ status: 'waiting_network', doneBytes: 8 })
  one.hold(true)
  await one.idle()
  fake.parts.set(bad, cut(text)[2] as Uint8Array)
  fake.seen.length = 0
  const two = fake.open()
  two.enter('s1')
  await until(() => two.status('s1', 'download/b/sound')?.status === 'done')
  // 确认过的前两片不再取
  expect(fake.seen).toHaveLength(3)
  expect(Buffer.from(readSlice(two.fileFor('s1', 'b', 'h'), 0, 100).bytes).toString()).toBe(text)
  expect(readSlice(two.fileFor('s1', 'b', 'h'), 16, 100)).toMatchObject({ exists: true, end: true })
  expect(two.ack('s1', 'download/b/sound')).toBe(true)
  expect(readSlice(two.fileFor('s1', 'b', 'h'), 0, 1).exists).toBe(false)
})

test('传文件：服务器说缺哪片才传哪片，重复的内容只传一次；带回新的序号；别处改过的交给人选', async () => {
  const text = 'sameSAMEsametail'
  const fake = sync()
  const one = fake.open()
  one.enter('s1')
  const put = () => {
    mkdirSync(join(one.fileFor('s1', 'b', 'h'), '..'), { recursive: true })
    writeFileSync(one.fileFor('s1', 'b', 'h'), text)
  }
  put()
  await one.add(job(text, 'upload'))
  await until(() => one.status('s1', 'upload/b/sound')?.status === 'done')
  expect(fake.seen.filter((s) => s.startsWith('PUT'))).toHaveLength(3)
  expect(one.status('s1', 'upload/b/sound')).toMatchObject({ doneBytes: 16, seq: 7, fromSeq: 3, epoch: 'e2' })
  one.ack('s1', 'upload/b/sound')
  fake.state.other = true
  put()
  await one.add(job(text, 'upload'))
  await until(() => one.status('s1', 'upload/b/sound')?.status === 'failed')
  expect(one.status('s1', 'upload/b/sound')).toMatchObject({ errorCode: 'other', otherJson: '{"state":"other","seq":9}' })
})

test('传到一半磁盘满：说明原因，已经取好的留着，有空间了接着取', async () => {
  const text = 'abcdefghijkl'
  const fake = sync()
  for (const piece of cut(text)) fake.parts.set(sha256(piece), piece)
  disk.full = /1_[0-9a-f]+\.part$/
  const one = fake.open()
  one.enter('s1')
  await one.add(job(text, 'download'))
  await until(() => one.status('s1', 'download/b/sound')?.errorCode === 'storage')
  expect(one.status('s1', 'download/b/sound')).toMatchObject({ status: 'waiting_network', doneBytes: 4 })
  disk.full = null
  await until(() => one.status('s1', 'download/b/sound')?.status === 'done')
  expect(fake.seen.filter((s) => s.endsWith(sha256(cut(text)[0] as Uint8Array)))).toHaveLength(1)
})

test('换过登录、换过账号、登录失效的都不接着传；人停下的重开也不动；取消的不会活过来', async () => {
  const text = 'abcdefgh'
  const fake = sync()
  for (const piece of cut(text)) fake.parts.set(sha256(piece), piece)
  const id = 'download/b/sound'
  const one = fake.open()
  await one.add(job(text, 'download'))
  fake.state.login = { account: 'someone', value: 'other', revision: 1 }
  one.enter('s1')
  await until(() => one.status('s1', id)?.status === 'failed')
  expect(one.status('s1', id)?.errorCode).toBe('signedOut')
  expect(fake.seen).toEqual([])
  fake.state.login = { account: 'me', value: 'new', revision: 2 }
  one.resume('s1', id)
  await until(() => one.status('s1', id)?.status === 'failed')
  expect(fake.seen).toEqual([])
  fake.state.login = null
  await expect(one.add(job(text, 'download'))).rejects.toThrow('sync.signedOut')
  // 重新认领一次，记下新的登录
  fake.state.login = { account: 'me', value: 'new', revision: 2 }
  fake.state.fail = () => new TypeError('net::ERR_INTERNET_DISCONNECTED')
  await one.add(job(text, 'download'))
  await until(() => one.status('s1', id)?.status === 'waiting_network')
  one.pause('s1', id)
  await one.idle()
  fake.state.fail = null
  const two = fake.open()
  two.enter('s1')
  two.wake()
  await two.idle()
  expect(two.status('s1', id, 'd')?.status).toBe('paused')
  expect(fake.seen).toEqual([])
  two.cancel('s1', id)
  expect(() => two.resume('s1', id)).toThrow('jobs.missing')
  await expect(two.add({ ...job(text, 'download'), inputDigest: 'changed' })).rejects.toThrow('jobs.changed')
})

test.each([
  [401, 'signedOut', 'failed'],
  [413, 'full', 'failed'],
  [404, 'http_404', 'failed'],
  [503, 'http_503', 'waiting_network'],
] as const)('服务器回答 %s：记成 %s，%s', async (status, code, state) => {
  const fake = sync()
  fake.state.fail = () => new Response('', { status })
  const one = fake.open()
  one.enter('s1')
  await one.add(job('abcd', 'download'))
  await until(() => one.status('s1', 'download/b/sound')?.errorCode === code)
  expect(one.status('s1', 'download/b/sound')?.status).toBe(state)
  one.cancel('s1', 'download/b/sound')
})

test('缓存：只清自己标记过的文件夹，还用得着的留下；一段一段交的大小对不上就不要', () => {
  const cache = join(root, 'cache')
  const stage = createStage(() => cache)
  const { session } = stage.begin({ space: 's1', area: 'upload', bookId: 'b', handle: 'h', size: 4 })
  expect(stage.parts()).toHaveLength(1)
  expect(() => stage.write('s2', session, new Uint8Array(1))).toThrow('files.session')
  stage.write('s1', session, new Uint8Array(4))
  stage.commit('s1', session)
  const kept = stage.place('s1', 'upload', 'b', 'h')
  writeFileSync(join(cache, 'old.exe'), 'old')
  expect(measure(cache, new Set([kept]))).toEqual({ bytes: 7, needed: 4 })
  clear(cache, new Set([kept]))
  expect(existsSync(kept)).toBe(true)
  expect(existsSync(join(cache, 'old.exe'))).toBe(false)

  const short = stage.begin({ space: 's1', area: 'ai', bookId: '', handle: 'x', size: 4 }).session
  stage.write('s1', short, new Uint8Array(2))
  expect(() => stage.commit('s1', short)).toThrow('files.size')
  const long = stage.begin({ space: 's1', area: 'ai', bookId: '', handle: 'x', size: 1 }).session
  expect(() => stage.write('s1', long, new Uint8Array(2))).toThrow('files.size')
  stage.begin({ space: 's1', area: 'ai', bookId: '', handle: 'y', size: 1 })
  stage.reset()
  expect(stage.parts()).toEqual([])

  // 用户自己的文件夹没有标记，一个文件也不碰
  const theirs = join(root, 'theirs')
  mkdirSync(theirs)
  writeFileSync(join(theirs, 'photo.jpg'), 'x')
  clear(theirs, new Set())
  expect(readdirSync(theirs)).toEqual(['photo.jpg'])
  expect(measure(theirs, new Set())).toEqual({ bytes: 0, needed: 0 })
  markCache(theirs)
  expect(measure(theirs, new Set()).bytes).toBe(1)
})
