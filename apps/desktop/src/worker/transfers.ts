import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { writeWhole } from '../main/disk.ts'
import type { DesktopTransfer, DesktopTransferJob } from '../main/shared.ts'
import { alarm, folderOf, isFull, keyOf, sha256, shelf } from './store.ts'

export interface Login {
  account: string
  value: string
  revision: number
}
export interface TransferRow extends DesktopTransfer {
  server: string
  remotePath: string
  mimeType: string
  parts: string[]
  title: string
  accountId: string
  revision: number
  /** 这件事的分片和暂存放在哪个缓存目录。换了目录，没有做完的仍在原处 */
  cache: string
  updatedAt: number
}
type Send = (url: string, init: RequestInit) => Promise<Response>
interface Deps {
  root: string
  cache(): string
  send: Send
  login(space: string, server: string): Promise<Login | null>
  tell(row: DesktopTransfer, title: string): void
  partSize?: number
  waits?: readonly number[]
}

const saved = z.discriminatedUnion('state', [z.object({ state: z.literal('saved'), seq: z.number(), from: z.number().optional(), epoch: z.string().optional() }), z.object({ state: z.literal('missing'), parts: z.array(z.string()) }), z.object({ state: z.literal('other') })])
class Stop extends Error {}
class Failed extends Error {
  readonly retry: boolean
  constructor(code: string, retry: boolean) {
    super(code)
    this.retry = retry
  }
}
const ACTIVE = ['pending', 'running', 'waiting_network']

/** 和 Android 的 TransferEngine 同一套协议：4 MiB 一片，先核对摘要再算数，断了只补没有确认的 */
export function createTransfers({ root, cache, send, login, tell, partSize = 4 * 1024 * 1024, waits = [2000, 5000, 15_000, 30_000, 60_000] }: Deps) {
  const rows = shelf<TransferRow>(root, 'transfers')
  const running = new Map<string, Promise<void>>()
  const bell = alarm()
  let active: string | null = null
  let held = false

  const name = (space: string, jobId: string) => `${space}\n${jobId}`
  const bookFile = (row: Pick<TransferRow, 'cache' | 'space' | 'bookId' | 'handle'>) => join(row.cache, folderOf(row.space), 'books', keyOf(row.bookId), keyOf(row.handle))
  const pieces = (row: TransferRow) => join(row.cache, folderOf(row.space), 'pieces', keyOf(row.jobId))
  const shown = ({ exists, jobId, bookId, direction, status, errorCode, doneBytes, totalBytes, seq, fromSeq, epoch, space, handle, inputDigest, otherJson }: TransferRow): DesktopTransfer => ({
    exists,
    jobId,
    bookId,
    direction,
    status,
    errorCode,
    doneBytes,
    totalBytes,
    seq,
    fromSeq,
    epoch,
    space,
    handle,
    inputDigest,
    otherJson,
  })
  const now = (row: TransferRow) => rows.load(row.space, row.jobId)
  function change(row: TransferRow, next: Partial<TransferRow>): TransferRow {
    const old = now(row) ?? row
    // 取消了的不会活过来；人停下的，在途的那一片回来也不改成进行中
    if (old !== row && next.status !== 'pending' && (old.status === 'cancelled' || (old.status === 'paused' && next.status !== 'cancelled' && next.status !== 'done'))) return old
    const saved = rows.save({ ...old, ...next, updatedAt: Date.now() })
    tell(shown(saved), saved.title)
    return saved
  }
  /** 停下、取消和换账号都在每一片之间看 */
  function check(row: TransferRow) {
    const status = now(row)?.status
    if (held || active !== row.space || !status || !ACTIVE.includes(status)) throw new Stop()
  }

  async function ask(row: TransferRow, who: Login, path: string, init: { method: string; body?: Uint8Array<ArrayBuffer> | string; type?: string }): Promise<Response> {
    check(row)
    let reply: Response
    try {
      reply = await send(`${row.server}${path}`, {
        method: init.method,
        headers: { 'x-yuibook-session': who.value, 'x-yuibook-account': who.account, 'x-yuibook-device': 'windows', origin: 'https://localhost', ...(init.type && { 'content-type': init.type }) },
        ...(init.body !== undefined && { body: init.body }),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(90_000),
      })
    } catch {
      throw new Failed('network', true)
    }
    if (reply.ok) return reply
    await reply.body?.cancel().catch(() => undefined)
    if (reply.status === 401 || reply.status === 403) throw new Failed('signedOut', false)
    if (reply.status === 413) throw new Failed('full', false)
    throw new Failed(`http_${reply.status}`, reply.status >= 500 || reply.status === 429)
  }
  const whole = async (reply: Response) => {
    try {
      return new Uint8Array(await reply.arrayBuffer())
    } catch {
      throw new Failed('network', true)
    }
  }

  async function download(row: TransferRow, who: Login) {
    const folder = pieces(row)
    mkdirSync(folder, { recursive: true })
    let done = 0
    for (const [i, hash] of row.parts.entries()) {
      check(row)
      const piece = join(folder, `${i}_${hash}.part`)
      if (existsSync(piece)) {
        const bytes = readFileSync(piece)
        if (sha256(bytes) === hash) {
          done += bytes.byteLength
          if (done > (now(row)?.doneBytes ?? 0)) change(row, { status: 'running', doneBytes: done })
          continue
        }
      }
      const bytes = await whole(await ask(row, who, `/api/files/parts/${hash}`, { method: 'GET' }))
      if (sha256(bytes) !== hash) throw new Failed('checksum', true)
      // 写好、换好名字才算确认，之后不会再要这一片
      writeWhole(piece, bytes)
      done += bytes.byteLength
      check(row)
      change(row, { status: 'running', errorCode: '', doneBytes: Math.max(done, now(row)?.doneBytes ?? 0) })
    }
    check(row)
    const target = bookFile(row)
    mkdirSync(join(target, '..'), { recursive: true })
    const temp = `${target}.tmp`
    const out = openSync(temp, 'w')
    let size = 0
    try {
      for (const [i, hash] of row.parts.entries()) {
        const bytes = readFileSync(join(folder, `${i}_${hash}.part`))
        for (let at = 0; at < bytes.byteLength; ) at += writeSync(out, bytes, at)
        size += bytes.byteLength
      }
      fsyncSync(out)
    } finally {
      closeSync(out)
    }
    if (row.totalBytes > 0 && size !== row.totalBytes) {
      rmSync(temp, { force: true })
      throw new Failed('sizeMismatch', true)
    }
    renameSync(temp, target)
    change(row, { status: 'done', errorCode: '', doneBytes: size })
    rmSync(folder, { recursive: true, force: true })
  }

  async function upload(row: TransferRow, who: Login) {
    const source = bookFile(row)
    if (!existsSync(source)) throw new Failed('missingFile', false)
    const size = statSync(source).size
    const chunks: { hash: string; at: number; length: number }[] = []
    const file = openSync(source, 'r')
    try {
      const buffer = new Uint8Array(partSize)
      const fill = (at: number, length: number) => {
        let got = 0
        while (got < length) {
          const n = readSync(file, buffer, got, length - got, at + got)
          if (!n) throw new Failed('missingFile', false)
          got += n
        }
        return buffer.slice(0, length)
      }
      for (let at = 0; at < size; at += partSize) {
        check(row)
        const length = Math.min(partSize, size - at)
        chunks.push({ hash: sha256(fill(at, length)), at, length })
        await new Promise(setImmediate)
      }
      for (let turn = 0; turn < 3; turn++) {
        const text = await (await ask(row, who, '/api/files/save', { method: 'POST', type: 'application/json', body: JSON.stringify({ epoch: row.epoch, path: row.remotePath, seq: row.seq, size, type: row.mimeType, parts: chunks.map((c) => c.hash) }) })).text().catch(() => {
          throw new Failed('network', true)
        })
        const read = saved.safeParse(safeJson(text))
        if (!read.success) throw new Failed('conflict', false)
        if (read.data.state === 'other') {
          change(row, { status: 'failed', errorCode: 'other', otherJson: text })
          return
        }
        if (read.data.state === 'saved') {
          change(row, { status: 'done', errorCode: '', doneBytes: size, seq: read.data.seq, fromSeq: read.data.from ?? -1, epoch: read.data.epoch ?? row.epoch })
          return
        }
        const missing = new Set(read.data.parts)
        // 服务器说还缺哪几片，别的都算已经确认。内容一样的只传一次
        let done = chunks.reduce((n, c) => n + (missing.has(c.hash) ? 0 : c.length), 0)
        change(row, { status: 'running', errorCode: '', doneBytes: Math.max(done, now(row)?.doneBytes ?? 0) })
        for (const hash of missing) {
          const same = chunks.filter((c) => c.hash === hash)
          const [first] = same
          if (!first) continue
          await (await ask(row, who, `/api/files/parts/${hash}`, { method: 'PUT', type: 'application/octet-stream', body: fill(first.at, first.length) })).body?.cancel().catch(() => undefined)
          done += same.reduce((n, c) => n + c.length, 0)
          if (ACTIVE.includes(now(row)?.status ?? '')) change(row, { status: 'running', doneBytes: Math.max(done, now(row)?.doneBytes ?? 0) })
        }
      }
      throw new Failed('broken', true)
    } finally {
      closeSync(file)
    }
  }

  async function work(space: string, jobId: string) {
    for (let turn = 0; ; turn++) {
      const row = rows.load(space, jobId)
      if (!row || !ACTIVE.includes(row.status) || held || active !== space) return
      try {
        const who = await login(space, row.server)
        // 换过登录、换过账号的，不能拿旧的任务接着传
        if (!who || who.account !== row.accountId || who.revision !== row.revision) throw new Failed('signedOut', false)
        change(row, { status: 'running', errorCode: '' })
        await (row.direction === 'download' ? download(row, who) : upload(row, who))
        return
      } catch (error) {
        if (error instanceof Stop) return
        const code = error instanceof Failed ? error.message : isFull(error) ? 'storage' : 'network'
        const again = !(error instanceof Failed) || error.retry
        const latest = rows.load(space, jobId)
        if (!latest || !ACTIVE.includes(latest.status)) return
        try {
          change(latest, { status: again ? 'waiting_network' : 'failed', errorCode: code })
        } catch {
          // 磁盘满时连状态也写不下，已经确认的分片都在，等一会儿再看
        }
        if (!again) return
        await bell.wait(waits[Math.min(turn, waits.length - 1)] ?? 60_000)
      }
    }
  }
  function start(space: string, jobId: string) {
    const key = name(space, jobId)
    if (running.has(key) || held || active !== space) return
    const going = work(space, jobId).finally(() => {
      if (running.get(key) === going) running.delete(key)
      // 刚停下又马上继续的，前一轮收完再接着做
      const row = rows.load(space, jobId)
      if (row?.status === 'pending') start(space, jobId)
    })
    running.set(key, going)
  }

  return {
    async add(job: DesktopTransferJob & { direction: 'download' | 'upload' }) {
      const who = await login(job.space, job.server)
      if (!who) throw new Error('sync.signedOut')
      const old = rows.load(job.space, job.jobId)
      if (old && (old.inputDigest !== (job.inputDigest ?? '') || old.direction !== job.direction)) throw new Error('jobs.changed')
      const row: TransferRow = {
        exists: true,
        jobId: job.jobId,
        bookId: job.bookId,
        direction: job.direction,
        status: 'pending',
        errorCode: '',
        doneBytes: old?.doneBytes ?? 0,
        totalBytes: job.totalBytes,
        seq: job.seq ?? 0,
        fromSeq: -1,
        epoch: job.epoch ?? '',
        space: job.space,
        handle: job.handle,
        inputDigest: job.inputDigest ?? '',
        otherJson: '',
        server: job.server,
        remotePath: job.remotePath,
        mimeType: job.mimeType ?? 'application/octet-stream',
        parts: job.parts ?? [],
        title: job.title,
        accountId: who.account,
        revision: who.revision,
        cache: old?.cache ?? cache(),
        updatedAt: Date.now(),
      }
      change(row, row)
      start(job.space, job.jobId)
      return { jobId: job.jobId, handle: job.handle }
    },
    pause(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (row && ACTIVE.includes(row.status)) change(row, { status: 'paused' })
      bell.ring()
    },
    resume(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (!row || row.status === 'done' || row.status === 'cancelled') throw new Error('jobs.missing')
      if (row.status === 'paused' || row.status === 'failed') change(row, { status: 'pending', errorCode: '' })
      start(space, jobId)
    },
    cancel(space: string, jobId: string) {
      const row = rows.load(space, jobId)
      if (row && row.status !== 'done') change(row, { status: 'cancelled' })
      bell.ring()
    },
    /** recoverDigest：网页重新认领。进程死掉时停在半路的，对得上才接着传 */
    status(space: string, jobId: string, recoverDigest = ''): DesktopTransfer | null {
      const row = rows.load(space, jobId)
      if (row && recoverDigest && recoverDigest === row.inputDigest && ACTIVE.includes(row.status)) start(space, jobId)
      return row && shown(row)
    },
    list: (space: string, unacked: boolean): DesktopTransfer[] =>
      rows
        .list(space)
        .filter((r) => !unacked || ['done', 'failed', 'cancelled'].includes(r.status))
        .map(shown),
    ack(space: string, jobId: string): boolean {
      const row = rows.load(space, jobId)
      if (!row || ACTIVE.includes(row.status)) return false
      rows.remove(space, jobId)
      rmSync(pieces(row), { recursive: true, force: true })
      // 取下来的已经放进书库，传上去的暂存也用不着了
      rmSync(bookFile(row), { force: true })
      return true
    },
    fileFor(space: string, bookId: string, handle: string): string {
      const row = rows.list(space).find((r) => r.bookId === bookId && r.handle === handle)
      return bookFile(row ?? { cache: cache(), space, bookId, handle })
    },
    /** 现在在用哪一套。只有这一套的会动，别的原样停着 */
    enter(space: string | null) {
      active = space
      bell.ring()
      if (space !== null && !held) for (const row of rows.list(space)) if (ACTIVE.includes(row.status)) start(space, row.jobId)
    },
    /** 退出或安装前先停收新的。不改成“用户暂停” */
    hold(on: boolean) {
      held = on
      bell.ring()
      if (!on && active !== null) this.enter(active)
    },
    wake: () => bell.ring(),
    idle: () => Promise.allSettled([...running.values()]).then(() => undefined),
    busy: (): TransferRow[] => (active === null ? [] : rows.list(active).filter((r) => ACTIVE.includes(r.status))),
    /** 还用得着的缓存文件夹，清理时要避开 */
    needed: (): Set<string> => new Set(rows.spaces().flatMap((space) => rows.list(space).flatMap((row) => [pieces(row), bookFile(row)]))),
  }
}
export type Transfers = ReturnType<typeof createTransfers>

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
/** 从暂存或取好的文件里读一段 */
export function readSlice(path: string, offset: number, length: number): { exists: boolean; bytes: Uint8Array<ArrayBuffer>; end: boolean } {
  if (!existsSync(path)) return { exists: false, bytes: new Uint8Array(0), end: true }
  const file = openSync(path, 'r')
  try {
    const size = statSync(path).size
    const bytes = new Uint8Array(Math.max(0, Math.min(length, size - offset)))
    let got = 0
    while (got < bytes.length) {
      const n = readSync(file, bytes, got, bytes.length - got, offset + got)
      if (!n) break
      got += n
    }
    return { exists: true, bytes: bytes.slice(0, got), end: offset + got >= size }
  } finally {
    closeSync(file)
  }
}
