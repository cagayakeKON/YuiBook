import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { open, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { type CloudFile, type CloudSpace, type FileSave, type FileSaved, type FilesDropped, type FilesPulled, PART, same } from '@yuibook/shared'
import { Refused } from '../auth/accounts.ts'
import { type Db, epochOf } from '../db/index.ts'
import { report } from '../errors.ts'

interface Row {
  path: string
  seq: number
  size: number
  type: string
  parts: string | null
}
interface Part {
  hash: string
  size: number
  packed: number
}
const PAGE = 500
/** 没有文件在用的段再留这么久：传了一半的能接着传，误删的来得及再用 */
const KEEP = 7 * 24 * 3600_000
const HOUR = 3600_000

/** 服务启动时先检查一次。运行中的清理失败只影响下一次重试，服务继续工作。 */
export function scheduleSweeps(sweep: () => void): () => void {
  const next = (hours: number) => setTimeout(run, hours * HOUR).unref()
  const run = () => {
    try {
      sweep()
      timer = next(24)
    } catch (error) {
      report('files.sweep', error)
      timer = next(1)
    }
  }
  let timer = next(24)
  return () => clearTimeout(timer)
}
const unpack = promisify(gunzip)
/** 限制解压后的体积。只把损坏的内容和超限算作上传格式不对。 */
function invalidPart(error: NodeJS.ErrnoException): never {
  if (['Z_DATA_ERROR', 'Z_BUF_ERROR', 'Z_NEED_DICT', 'ERR_BUFFER_TOO_LARGE'].includes(error.code ?? '')) throw new Refused('badRequest')
  throw error
}
const fileOf = ({ path, seq, size, type, parts }: Row): CloudFile => ({ path, seq, file: parts === null ? null : { size, type, parts: JSON.parse(parts) } })
/** 第几段有多大：都是一整段，除了最后一段 */
const sizeOf = (size: number, n: number): number => Math.min(PART, size - n * PART)

/** 用户的文件。清单在数据库里，每一段按内容的指纹存在硬盘上，同一个账号里一样的只有一份 */
export function filesIn(db: Db, folder: string, limit: number, now: () => number = Date.now) {
  const top = db.prepare<[string], { seq: number | null }>('SELECT max(seq) AS seq FROM files WHERE account = ?')
  const after = db.prepare<[string, number, number], Row>('SELECT path, seq, size, type, parts FROM files WHERE account = ? AND seq > ? ORDER BY seq LIMIT ?')
  const one = db.prepare<[string, string], Row>('SELECT path, seq, size, type, parts FROM files WHERE account = ? AND path = ?')
  const numbered = db.prepare<[string, number], Row>('SELECT path, seq, size, type, parts FROM files WHERE account = ? AND seq = ?')
  const put = db.prepare('INSERT INTO files (account, path, seq, size, type, parts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account, path) DO UPDATE SET seq = excluded.seq, size = excluded.size, type = excluded.type, parts = excluded.parts')
  const part = db.prepare<[string, string], Part>('SELECT hash, size, packed FROM parts WHERE account = ? AND hash = ?')
  // 补传的段可能已经有文件在用，即使还没再次交清单也不能清掉。
  const addPart = db.prepare(`INSERT INTO parts (account, hash, size, packed, free_since)
    VALUES (@account, @hash, @size, @packed, CASE WHEN NOT EXISTS (SELECT 1 FROM file_parts WHERE account = @account AND hash = @hash) THEN @now END)
    ON CONFLICT (account, hash) DO UPDATE SET size = excluded.size, packed = excluded.packed, free_since = excluded.free_since`)
  const dropPart = db.prepare('DELETE FROM parts WHERE account = ? AND hash = ? AND free_since IS NOT NULL')
  const linked = db.prepare('SELECT 1 FROM file_parts WHERE account = ? AND hash = ? LIMIT 1')
  const used = db.prepare<[string], { bytes: number | null }>('SELECT sum(packed) AS bytes FROM parts WHERE account = ?')
  const inUse = db.prepare<[string], { bytes: number | null }>('SELECT sum(packed) AS bytes FROM parts WHERE account = ? AND free_since IS NULL')
  const freeOf = db.prepare<[string], { account: string; hash: string }>('SELECT account, hash FROM parts WHERE account = ? AND free_since IS NOT NULL')
  const freeBefore = db.prepare<[number], { account: string; hash: string }>('SELECT account, hash FROM parts WHERE free_since < ?')
  const link = db.prepare('INSERT OR IGNORE INTO file_parts (account, hash, path) VALUES (?, ?, ?)')
  const unlink = db.prepare('DELETE FROM file_parts WHERE account = ? AND path = ?')
  const taken = db.prepare('UPDATE parts SET free_since = NULL WHERE account = ? AND hash = ? AND free_since IS NOT NULL')
  const freed = db.prepare('UPDATE parts SET free_since = ? WHERE account = ? AND hash = ? AND free_since IS NULL AND NOT EXISTS (SELECT 1 FROM file_parts f WHERE f.account = parts.account AND f.hash = parts.hash)')

  const topOf = (account: string): number => top.get(account)?.seq ?? 0
  const check = (account: string, known: string | undefined, seq: number) => {
    if ((known !== undefined && known !== epochOf(db)) || seq > topOf(account)) throw new Refused('restart')
  }
  const placeOf = (account: string, hash: string): string => join(folder, account, hash.slice(0, 2), hash)
  const has = (account: string, hash: string): boolean => part.get(account, hash) !== undefined && existsSync(placeOf(account, hash))
  /** 每一段单独核对、提交。某一段失败，其他段已经删掉的文件不能跟着数据库一起回滚。 */
  const remove = db.transaction((account: string, hash: string) => {
    if (linked.get(account, hash)) taken.run(account, hash)
    else if (dropPart.run(account, hash).changes) rmSync(placeOf(account, hash), { force: true })
  }).immediate
  const clear = (list: readonly { account: string; hash: string }[]) => {
    let failure: unknown
    for (const { account, hash } of list) {
      try {
        remove(account, hash)
      } catch (error) {
        failure ??= error
      }
    }
    if (failure) throw failure
  }
  /** 放不放得下。不够时先删没有文件在用的 */
  const makeRoom = (account: string, more: number, keep: readonly string[] = []) => {
    if ((used.get(account)?.bytes ?? 0) + more <= limit) return
    const free = freeOf.all(account).filter((p) => !keep.includes(p.hash))
    const back = free.reduce((sum, p) => sum + (part.get(account, p.hash)?.packed ?? 0), 0)
    if ((used.get(account)?.bytes ?? 0) - back + more > limit) throw new Refused('full')
    clear(free)
  }
  // 预查清单后还有别的上传。临时文件写完再核对一次，查额度和登记这段之间不能插进另一笔。
  const finishPart = db.transaction((account: string, hash: string, size: number, packed: number, half: string): boolean => {
    if (has(account, hash)) return false
    const more = packed - (part.get(account, hash)?.packed ?? 0)
    if ((used.get(account)?.bytes ?? 0) + more > limit) throw new Refused('full')
    addPart.run({ account, hash, size, packed, now: now() })
    renameSync(half, placeOf(account, hash))
    return true
  }).immediate
  const bind = (account: string, path: string, parts: readonly string[]) => {
    for (const hash of new Set(parts)) {
      link.run(account, hash, path)
      taken.run(account, hash)
    }
  }
  /** 换成这几段。原来的段没有别的文件用了，就开始算它空着 */
  const replace = (account: string, path: string, seq: number, next: { size: number; type: string; parts: readonly string[] } | null) => {
    const old: string[] = JSON.parse(one.get(account, path)?.parts ?? '[]')
    put.run(account, path, seq, next?.size ?? 0, next?.type ?? '', next && JSON.stringify(next.parts))
    unlink.run(account, path)
    if (next) bind(account, path, next.parts)
    for (const hash of new Set(old)) freed.run(now(), account, hash)
  }

  async function readPart(account: string, hash: string): Promise<{ bytes: Buffer<ArrayBuffer>; packed: boolean }> {
    const found = part.get(account, hash)
    if (!found) throw new Refused('notFound')
    const bytes = await readFile(placeOf(account, hash)).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') throw new Refused('notFound')
      throw e
    })
    return { bytes, packed: found.packed < found.size }
  }
  /** 一段里的一截。只要两个字节时不用读整段 */
  async function slice(account: string, hash: string, from: number, to: number): Promise<Uint8Array<ArrayBuffer>> {
    const found = part.get(account, hash)
    if (!found) throw new Refused('notFound')
    if (found.packed < found.size) return new Uint8Array(await unpack((await readPart(account, hash)).bytes)).slice(from, to)
    const file = await open(placeOf(account, hash))
    try {
      const { buffer, bytesRead } = await file.read(new Uint8Array(to - from), 0, to - from, from)
      return buffer.subarray(0, bytesRead)
    } finally {
      await file.close()
    }
  }

  const prepare = db.transaction((account: string, { epoch: known, path, seq, size, type, parts }: FileSave): FileSaved => {
    check(account, known, 0)
    if (parts.length !== Math.ceil(size / PART)) throw new Refused('badRequest')
    const found = one.get(account, path)
    const there = found && fileOf(found)
    const next = { size, type, parts }
    const isSame = same(there?.file, next)
    if ((there?.seq ?? 0) !== seq && !isSame) {
      if (!there) throw new Refused('restart')
      return { state: 'other', file: there }
    }
    const missing = [...new Set(parts)].filter((hash) => !has(account, hash))
    if (missing.length) return { state: 'missing', parts: missing }
    const from = topOf(account)
    if (parts.some((hash, n) => part.get(account, hash)?.size !== sizeOf(size, n))) throw new Refused('badRequest')
    if (there && isSame) {
      // 从备份恢复后，清单还在，段可能是刚补传的。补回引用，保留清单原来的序号。
      bind(account, path, parts)
      return { state: 'saved', seq: there.seq, from }
    }
    replace(account, path, from + 1, next)
    return { state: 'saved', seq: from + 1, from }
  }).immediate as (account: string, file: FileSave) => FileSaved

  return {
    topOf,
    space: (account: string): CloudSpace => ({ used: inUse.get(account)?.bytes ?? 0, limit }),
    pull(account: string, from: number, known?: string): FilesPulled {
      check(account, known, from)
      const rows = after.all(account, from, PAGE + 1)
      const files = rows.slice(0, PAGE).map(fileOf)
      return { epoch: epochOf(db), files, seq: files.at(-1)?.seq ?? from, more: rows.length > PAGE }
    },
    one: (account: string, path: string): CloudFile | null => {
      const found = one.get(account, path)
      return found ? fileOf(found) : null
    },
    /** 存一个文件：段都在了才存。硬盘上没有的也算缺，丢过文件时重传一遍就补上了 */
    save(account: string, file: FileSave): FileSaved {
      const result = prepare(account, file)
      if (result.state === 'missing') {
        // 清理硬盘放在清单事务之外。已有记录但硬盘上丢了的，补传时按实际差额检查。
        const more = result.parts.reduce((sum, hash) => sum + (part.get(account, hash) ? 0 : sizeOf(file.size, file.parts.indexOf(hash))), 0)
        makeRoom(account, more, file.parts)
      }
      return result
    },
    /** 删掉。后来别的设备又换过的不删 */
    drop: db.transaction((account: string, known: string, files: readonly { path: string; seq: number }[]): FilesDropped => {
      check(account, known, 0)
      const from = topOf(account)
      let to = from
      const dropped: FilesDropped['dropped'] = []
      for (const { path, seq } of files) {
        const there = one.get(account, path)
        if (!there || there.parts === null) dropped.push({ path, seq: there?.seq ?? 0 })
        else if (there.seq === seq) {
          replace(account, path, ++to, null)
          dropped.push({ path, seq: to })
        }
      }
      return { dropped, from, to }
    }).immediate as (account: string, known: string, files: readonly { path: string; seq: number }[]) => FilesDropped,
    /** 收一段。内容和指纹对不上的不要 */
    async putPart(account: string, hash: string, bytes: Uint8Array<ArrayBuffer>, packed: boolean): Promise<void> {
      if (has(account, hash)) return
      const raw = packed ? await unpack(bytes, { maxOutputLength: PART }).catch(invalidPart) : bytes
      if (!raw.byteLength || raw.byteLength > PART || createHash('sha256').update(raw).digest('hex') !== hash) throw new Refused('badRequest')
      // 压了反而更大的，存原来的
      const kept = bytes.byteLength < raw.byteLength ? bytes : raw
      const place = placeOf(account, hash)
      mkdirSync(join(place, '..'), { recursive: true })
      const half = `${place}.${randomUUID()}`
      let saved = false
      try {
        await writeFile(half, kept, { flush: true })
        saved = finishPart(account, hash, raw.byteLength, kept.byteLength, half)
      } finally {
        if (!saved) await rm(half, { force: true })
      }
    },
    readPart,
    /** 一整个小文件，正文这样的。没有就是 null */
    async whole(account: string, path: string): Promise<Buffer | null> {
      const found = one.get(account, path)
      const file = found && fileOf(found).file
      if (!file) return null
      const parts: Buffer[] = []
      for (const hash of file.parts) {
        const { bytes, packed } = await readPart(account, hash)
        parts.push(packed ? await unpack(bytes) : bytes)
      }
      return Buffer.concat(parts)
    },
    /** 一整个文件里的一截，边读边给。不是录音、找不到的是 null */
    listen(account: string, seq: number): { size: number; type: string; read(from: number, to: number): ReadableStream<Uint8Array> } | null {
      const { file } = fileOf(numbered.get(account, seq) ?? { path: '', seq, size: 0, type: '', parts: null })
      if (!file?.type.startsWith('audio/')) return null
      return {
        size: file.size,
        type: file.type,
        read(from, to) {
          let at = from
          return new ReadableStream({
            async pull(out) {
              if (at >= to) return out.close()
              const n = Math.floor(at / PART)
              const start = n * PART
              const end = Math.min(to, start + PART, at + 256 * 1024)
              try {
                const piece = await slice(account, file.parts[n] ?? '', at - start, end - start)
                if (!piece.byteLength) throw new Error('读取的分片长度小于预期')
                at += piece.byteLength
                if (out.desiredSize) out.enqueue(piece)
              } catch (error) {
                // 响应已经发出，不能再交给 HTTP 错误处理，也不能把磁盘路径带出去。
                report('files.listen', error)
                out.error(new Error('broken'))
              }
            },
          })
        },
      }
    },
    /** 真的删掉空了很久的段。开着时每天做一次 */
    sweep: (): void => clear(freeBefore.all(now() - KEEP)),
  }
}
export type Files = ReturnType<typeof filesIn>
