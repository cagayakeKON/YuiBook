import { existsSync, readFileSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeWhole } from '../main/disk.ts'
import { endpointOf } from '../main/route.ts'
import type { DesktopAi, DesktopAiBatch, DesktopAiResult, DesktopAiState, DesktopService } from '../main/shared.ts'
import { alarm, isFull, keyOf, shelf } from './store.ts'

export interface Key {
  value: string
  revision: number
}
interface Item {
  itemId: string
  service: DesktopService
  operation: 'chat' | 'speech' | 'listen'
  query: string
  contentType: string
  isBinary: boolean
  inputDigest: string
}
export interface BatchRow {
  space: string
  jobId: string
  kind: DesktopAi['kind']
  bookId: string
  title: string
  concurrency: number
  inputDigest: string
  items: Item[]
  /** 每家服务的密钥是第几版。换过密钥，要重新交一次才接着做 */
  revisions: Partial<Record<DesktopService, number>>
  status: DesktopAiState
  errorReason: string
  updatedAt: number
}
type Send = (url: string, init: RequestInit) => Promise<Response>
interface Deps {
  root: string
  send: Send
  key(space: string, service: DesktopService): Promise<Key | null>
  /** 暂存的录音片段搬进这一批 */
  staged(space: string, handle: string): string
  tell(row: DesktopAi, title: string): void
  retries?: readonly number[]
  waits?: readonly number[]
  /** 发请求以前至少要有这么多空间，免得付了钱却存不下 */
  room?: number
  free?(path: string): number
}
const ACTIVE: DesktopAiState[] = ['pending', 'running', 'waiting_network']
/** 连都没有连上的，一定没有算钱，可以放心再发 */
const UNSENT = /ERR_(?:NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|CONNECTION_REFUSED|CONNECTION_FAILED|CONNECTION_TIMED_OUT|ADDRESS_UNREACHABLE|ADDRESS_INVALID|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|SSL_\w+|CERT_\w+)|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/
export const neverSent = (error: unknown): boolean => {
  for (let at = error; at instanceof Error; at = at.cause) if (UNSENT.test(`${at.message} ${(at as NodeJS.ErrnoException).code ?? ''}`)) return true
  return false
}
type End = 'saved' | 'failed' | 'stopped' | 'auth' | 'balance' | 'busy' | 'network' | 'uncertain' | 'storage'

/**
 * 整章解释、整章朗读和录音识别的后台批次。每一项：
 * 先记下“发出去了”，再发；回答先完整存好，再算完成。
 * 重开时只有“发出去了”、没有回答的，可能已经算了钱，不自动再发，交给人决定。
 */
export function createBatches({ root, send, key, staged, tell, retries = [1500, 4000, 9000], waits = [30_000, 60_000, 120_000, 300_000], room = 64 * 1024 * 1024, free = (path) => statfsSync(path).bavail * statfsSync(path).bsize }: Deps) {
  const rows = shelf<BatchRow>(root, 'ai')
  const running = new Map<string, Promise<void>>()
  const flying = new Map<string, { sending: number; waiting: number; retryAt: number }>()
  /** 付过钱、磁盘满了没有存下的，先留在内存里 */
  const unsaved = new Map<string, Uint8Array>()
  const bell = alarm()
  let active: string | null = null
  let held = false

  const name = (row: { space: string; jobId: string }) => `${row.space}\n${row.jobId}`
  const file = (row: { space: string; jobId: string }, item: string, end: 'body' | 'out' | 'err' | 'sent' | 'head') => join(rows.folder(row.space, row.jobId), `${keyOf(item)}.${end}`)
  const has = (path: string) => existsSync(path) && statSync(path).size > 0
  type State = 'done' | 'failed' | 'uncertain' | 'todo'
  /** 看过的先记着，一章几百句时不用每次都去翻磁盘。文件一动就忘掉那一项 */
  const known = new Map<string, State>()
  const forget = (row: { space: string; jobId: string }, item: string) => known.delete(`${name(row)}\n${item}`)
  function stateOf(row: BatchRow, item: Item): State {
    const at = `${name(row)}\n${item.itemId}`
    const seen = known.get(at)
    if (seen) return seen
    const state = has(file(row, item.itemId, 'out')) ? 'done' : has(file(row, item.itemId, 'err')) ? 'failed' : existsSync(file(row, item.itemId, 'sent')) ? 'uncertain' : 'todo'
    known.set(at, state)
    return state
  }
  function remove(space: string, jobId: string) {
    for (const item of rows.load(space, jobId)?.items ?? []) forget({ space, jobId }, item.itemId)
    rows.remove(space, jobId)
  }
  function shown(row: BatchRow): DesktopAi {
    const states = row.items.map((i) => stateOf(row, i))
    const now = [...flying].filter(([at]) => at.startsWith(`${name(row)}\n`)).map(([, one]) => one)
    return {
      exists: true,
      jobId: row.jobId,
      bookId: row.bookId,
      kind: row.kind,
      status: row.status,
      errorReason: row.errorReason,
      done: states.filter((s) => s === 'done').length,
      failed: states.filter((s) => s === 'failed').length,
      total: row.items.length,
      space: row.space,
      inputDigest: row.inputDigest,
      itemIds: row.items.map((i) => i.itemId),
      sending: now.reduce((n, a) => n + a.sending, 0),
      waiting: now.reduce((n, a) => n + a.waiting, 0),
      retryAt: now.reduce((soon, a) => (a.retryAt && (!soon || a.retryAt < soon) ? a.retryAt : soon), 0),
    }
  }
  function change(row: BatchRow, next: Partial<BatchRow>): BatchRow {
    const old = rows.load(row.space, row.jobId) ?? row
    // 人停下或取消的，在途的回答照存，状态不改回去
    if (old !== row && next.status && next.status !== 'pending' && next.status !== 'done' && (old.status === 'cancelled' || (old.status === 'paused_user' && next.status !== 'cancelled'))) return old
    const saved = rows.save({ ...old, ...next, updatedAt: Date.now() })
    tell(shown(saved), saved.title)
    return saved
  }
  const going = (row: BatchRow) => !held && active === row.space && ACTIVE.includes(rows.load(row.space, row.jobId)?.status ?? 'cancelled')

  /** 付过钱的先存好。存不下就留着，一直试到存下为止，期间不再发新的 */
  function keep(row: BatchRow, item: Item, bytes: Uint8Array): boolean {
    const at = `${name(row)}\n${item.itemId}`
    try {
      writeWhole(file(row, item.itemId, 'out'), bytes)
      unsaved.delete(at)
      rmSync(file(row, item.itemId, 'sent'), { force: true })
      return true
    } catch (error) {
      if (!isFull(error) && !['EACCES', 'EPERM', 'EBUSY', 'EIO'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      unsaved.set(at, bytes)
      return false
    } finally {
      forget(row, item.itemId)
    }
  }

  async function one(row: BatchRow, item: Item): Promise<End> {
    const at = `${name(row)}\n${item.itemId}`
    const url = endpointOf(item.service, item.operation, item.query)
    if (!url) return 'failed'
    const fly = (sending: number, waiting: number, retryAt = 0) => {
      flying.set(at, { sending, waiting, retryAt })
      const latest = rows.load(row.space, row.jobId)
      if (latest) tell(shown(latest), latest.title)
    }
    const mark = file(row, item.itemId, 'sent')
    try {
      for (let turn = 0; ; turn++) {
        if (!going(row)) return 'stopped'
        const secret = await key(row.space, item.service)
        if (!secret || secret.revision !== row.revisions[item.service]) return 'auth'
        if (!going(row)) return 'stopped'
        const rest = async (ms: number) => {
          fly(0, 0, Date.now() + ms)
          await bell.wait(ms)
        }
        let reply: Response
        let body: Buffer<ArrayBuffer>
        try {
          if (free(rows.folder(row.space, row.jobId)) < room) return 'storage'
          body = readFileSync(file(row, item.itemId, 'body')) as Buffer<ArrayBuffer>
          writeWhole(mark, String(Date.now()))
        } catch (error) {
          rmSync(mark, { force: true })
          if (isFull(error)) return 'storage'
          throw error
        }
        try {
          fly(0, 1)
          reply = await send(url, {
            method: 'POST',
            headers: { authorization: `${item.service === 'deepgram' ? 'Token' : 'Bearer'} ${secret.value}`, 'content-type': item.contentType },
            body,
            redirect: 'error',
            credentials: 'omit',
            cache: 'no-store',
            signal: AbortSignal.timeout(item.operation === 'listen' ? 240_000 : 150_000),
          })
          if (reply.ok) {
            const bytes = new Uint8Array(await reply.arrayBuffer())
            if (!bytes.byteLength) return 'uncertain'
            const head = { type: reply.headers.get('content-type')?.slice(0, 200) ?? '', id: reply.headers.get('x-generation-id')?.slice(0, 200) ?? '' }
            // 只用来问实际花费，存不下也不影响结果
            if (head.id || head.type) swallow(() => writeWhole(file(row, item.itemId, 'head'), JSON.stringify(head)))
            return keep(row, item, bytes) ? 'saved' : 'storage'
          }
        } catch (error) {
          // 已经发出去、没有收到完整回答的，不知道算没算钱
          if (!neverSent(error)) return 'uncertain'
          rmSync(mark, { force: true })
          const wait = retries[turn]
          if (wait === undefined) return 'network'
          await rest(wait)
          continue
        }
        // 有回答、但不是成功：这一次没有算钱
        const said = (await reply.text().catch(() => '')).slice(0, 1024)
        rmSync(mark, { force: true })
        if (reply.status === 401 || reply.status === 403) return 'auth'
        const inFlight = reply.status === 402 && /openrouter_in_flight_budget/i.test(said)
        if (reply.status === 402 && !inFlight) return 'balance'
        if (inFlight || reply.status === 429 || reply.status === 408 || reply.status >= 500) {
          const wait = retries[turn]
          if (wait === undefined) return 'busy'
          const after = Number(reply.headers.get('retry-after'))
          await rest(after > 0 ? Math.min(after * 1000, 30_000) : wait)
          continue
        }
        writeWhole(file(row, item.itemId, 'err'), JSON.stringify({ httpStatus: reply.status, error: said }))
        return 'failed'
      }
    } finally {
      flying.delete(at)
      forget(row, item.itemId)
    }
  }

  async function round(space: string, jobId: string): Promise<'again' | 'end'> {
    let row = rows.load(space, jobId)
    if (!row) return 'end'
    // 上一次没有存下的先补存，要停下时也再试一次
    for (const item of row.items) {
      const bytes = unsaved.get(`${name(row)}\n${item.itemId}`)
      if (bytes && !keep(row, item, bytes)) {
        if (!going(row)) return 'end'
        change(row, { status: 'waiting_network', errorReason: 'storage' })
        return 'again'
      }
    }
    if (!going(row)) return 'end'
    row = change(row, { status: 'running', errorReason: '' })
    const batch = row
    const todo = batch.items.filter((item) => stateOf(batch, item) === 'todo')
    const ends = new Set<End>()
    const halt = () => ends.has('auth') || ends.has('balance') || ends.has('storage') || ends.has('stopped')
    await Promise.all(
      Array.from({ length: Math.min(batch.concurrency, todo.length) }, async () => {
        for (;;) {
          if (halt() || !going(batch)) return
          const item = todo.shift()
          if (!item) return
          const end = await one(batch, item)
          ends.add(end)
          const latest = rows.load(space, jobId)
          if (latest) tell(shown(latest), latest.title)
        }
      }),
    )
    const latest = rows.load(space, jobId)
    if (!latest) return 'end'
    const states = batch.items.map((item) => stateOf(batch, item))
    // 停下的时候正好都做完了，也算做完
    if (states.every((s) => s === 'done')) {
      if (latest.status !== 'cancelled') change(latest, { status: 'done', errorReason: '' })
      return 'end'
    }
    if (!going(batch)) return 'end'
    const stop = (status: DesktopAiState, errorReason: string) => {
      change(latest, { status, errorReason })
      return status === 'waiting_network' ? 'again' : 'end'
    }
    if (ends.has('auth')) return stop('failed', 'auth')
    if (ends.has('balance')) return stop('failed', 'balance')
    if (ends.has('storage')) return stop('waiting_network', 'storage')
    if (ends.has('busy')) return stop('waiting_network', 'busy')
    if (ends.has('network')) return stop('waiting_network', 'network')
    if (states.includes('todo')) return stop('waiting_network', 'network')
    return stop('failed', states.includes('uncertain') ? 'uncertain' : 'items')
  }
  async function work(space: string, jobId: string) {
    for (let turn = 0; ; turn++) {
      if ((await round(space, jobId)) === 'end') return
      await bell.wait(waits[Math.min(turn, waits.length - 1)] ?? 300_000)
    }
  }
  function start(space: string, jobId: string) {
    const at = name({ space, jobId })
    if (running.has(at) || held || active !== space) return
    const mine = work(space, jobId)
      .catch((error: unknown) => {
        const row = rows.load(space, jobId)
        if (row && ACTIVE.includes(row.status)) change(row, { status: 'failed', errorReason: isFull(error) ? 'storage' : 'items' })
      })
      .finally(() => {
        if (running.get(at) === mine) running.delete(at)
        const row = rows.load(space, jobId)
        if (row?.status === 'pending') start(space, jobId)
        // 停收以后，在途的都收完了：换成可以自动接着做的暂停，不是人停下的
        else if (held && row && (row.status === 'running' || row.status === 'waiting_network')) change(row, { status: 'paused_timeout' })
      })
    running.set(at, mine)
  }

  return {
    async add(batch: DesktopAiBatch) {
      const old = rows.load(batch.space, batch.jobId)
      if (old && old.inputDigest !== (batch.inputDigest ?? '')) throw new Error('jobs.changed')
      if (old && running.has(name(old))) return { jobId: old.jobId, total: old.items.length }
      const revisions: BatchRow['revisions'] = {}
      for (const service of new Set(batch.items.map((i) => i.service))) {
        const secret = await key(batch.space, service)
        if (!secret) throw new Error(`${service}.key`)
        revisions[service] = secret.revision
      }
      if (new Set(batch.items.map((i) => i.itemId)).size !== batch.items.length) throw new Error('jobs.input')
      const items: Item[] = batch.items.map((i) => ({ itemId: i.itemId, service: i.service, operation: i.operation, query: i.query ?? '', contentType: i.contentType ?? 'application/json', isBinary: i.isBinary === true, inputDigest: i.inputDigest ?? '' }))
      if (items.some((i) => !endpointOf(i.service, i.operation, i.query))) throw new Error('jobs.endpoint')
      const row: BatchRow = { space: batch.space, jobId: batch.jobId, kind: batch.kind, bookId: batch.bookId, title: batch.title, concurrency: batch.concurrency ?? 3, inputDigest: batch.inputDigest ?? '', items, revisions, status: 'pending', errorReason: '', updatedAt: Date.now() }
      rows.prepare(batch.space, batch.jobId)
      for (const [n, given] of batch.items.entries()) {
        const item = items[n] as Item
        // 付过钱的留着。没有回答的，再交一次就是人已经同意重新发
        if (stateOf(row, item) === 'done') continue
        for (const end of ['sent', 'err'] as const) rmSync(file(row, item.itemId, end), { force: true })
        forget(row, item.itemId)
        const body = file(row, item.itemId, 'body')
        if (given.stagedBodyHandle) {
          const from = staged(batch.space, given.stagedBodyHandle)
          if (existsSync(from)) moveFile(from, body)
          else if (!existsSync(body)) throw new Error('files.missing')
        } else writeWhole(body, given.bodyBase64 ? Buffer.from(given.bodyBase64, 'base64') : (given.body ?? ''))
      }
      tell(shown(rows.save(row)), row.title)
      start(batch.space, batch.jobId)
      return { jobId: batch.jobId, total: items.length }
    },
    pause(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (row && (ACTIVE.includes(row.status) || row.status === 'paused_timeout')) change(row, { status: 'paused_user' })
      bell.ring()
    },
    resume(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (!row || row.status === 'cancelled' || row.status === 'done') throw new Error('jobs.missing')
      if (!ACTIVE.includes(row.status)) change(row, { status: 'pending', errorReason: '' })
      start(space, jobId)
    },
    cancel(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (row && row.status !== 'done') change(row, { status: 'cancelled' })
      bell.ring()
    },
    status(space: string, jobId: string): DesktopAi | null {
      const row = rows.load(space, jobId)
      return row && shown(row)
    },
    list: (space: string, unacked: boolean): DesktopAi[] =>
      rows
        .list(space)
        .filter((r) => !unacked || ['done', 'failed', 'cancelled'].includes(r.status))
        .map(shown),
    result(space: string, jobId: string, itemId: string): DesktopAiResult {
      const row = rows.load(space, jobId)
      const item = row?.items.find((i) => i.itemId === itemId)
      if (!row || !item) return { ready: false }
      const state = stateOf(row, item)
      if (state === 'failed') return { ready: false, failed: true, error: readFileSync(file(row, itemId, 'err'), 'utf8') }
      if (state !== 'done') return { ready: false }
      const bytes = readFileSync(file(row, itemId, 'out'))
      const head = readJson(file(row, itemId, 'head')) as { type?: string; id?: string } | null
      return { ready: true, itemId, ...(head?.type && { type: head.type }), ...(head?.id && { id: head.id }), ...(item.isBinary ? { base64: bytes.toString('base64') } : { text: bytes.toString('utf8') }) }
    },
    ack(space: string, jobId: string): boolean {
      const row = rows.load(space, jobId)
      if (!row || ACTIVE.includes(row.status) || running.has(name(row))) return false
      remove(space, jobId)
      return true
    },
    drop(space: string, jobId: string) {
      this.cancel(space, jobId)
      remove(space, jobId)
    },
    enter(space: string | null) {
      active = space
      bell.ring()
      if (space !== null && !held) for (const row of rows.list(space)) if (ACTIVE.includes(row.status)) start(space, row.jobId)
    },
    hold(on: boolean) {
      held = on
      bell.ring()
      if (!on && active !== null) {
        for (const row of rows.list(active)) if (row.status === 'paused_timeout') change(row, { status: 'pending' })
        this.enter(active)
      }
    },
    wake: () => bell.ring(),
    idle: () => Promise.allSettled([...running.values()]).then(() => undefined),
    busy: (): BatchRow[] => (active === null ? [] : rows.list(active).filter((r) => ACTIVE.includes(r.status))),
    /** 这一刻在途、可能已经算钱的有几个 */
    flying: () => flying.size + unsaved.size,
  }
}
export type Batches = ReturnType<typeof createBatches>

function swallow(run: () => void) {
  try {
    run()
  } catch {
    // 见调用处
  }
}
/** 缓存目录可能在另一块盘上，那时不能直接改名 */
function moveFile(from: string, to: string) {
  try {
    renameSync(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    writeWhole(to, readFileSync(from))
    rmSync(from, { force: true })
  }
}
