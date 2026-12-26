import type { CloudFile } from '@yuibook/shared'
import Dexie, { type Table } from 'dexie'

/** 云端的一个文件，和手上有没有 */
export interface Held extends CloudFile {
  previous?: CloudFile['file']
  restoring?: boolean
  // 基准是备份恢复前最后确认过的清单。
  baseline?: CloudFile['file']
  /** 手上的是云端的第几号。0 是手上没有，-1 是手上有、还没有和云端对过 */
  mine: number
}
interface Place {
  /** 'rows'、'files'，或者一格的名字 */
  id: string
  seq: number
  /** 服务器那份数据库的编号。一格的不用写 */
  epoch: string | null
}
type Stamp = { id: string; seq: number; full?: string; digest?: string; previous?: string; restoring?: boolean }
export type Conflict = { id: string; key: string; kind: string; seq: number; mine: unknown; theirs: unknown; mark?: number }
class Cloud extends Dexie {
  conflicts!: Table<Conflict, string>
  places!: Table<Place, string>
  /** 服务器上的每一行，我们看到的是第几号 */
  seqs!: Table<Stamp, string>
  files!: Table<Held, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ places: 'id', seqs: 'id', files: 'path' })
    this.version(2).stores({ conflicts: 'id,kind' })
  }
}
const DEVICE = 'device'
/** 记录以外的同步到哪里了。清掉只会多比一遍，不会丢东西 */
export function createCloudTable(name: string) {
  const db = new Cloud(name)
  const idOf = (shelf: string, key: string) => `${shelf} ${key}`
  return {
    conflicts: db.conflicts,
    stamps: (shelf: string, keys: readonly string[]) => db.seqs.bulkGet(keys.map((k) => idOf(shelf, k))),
    deleted: () => db.seqs.filter((s) => s.restoring === true && s.digest === 'deleted').toArray(),
    async place(id: string): Promise<{ seq: number; epoch: string | null }> {
      return (await db.places.get(id)) ?? { seq: 0, epoch: null }
    },
    async move(id: string, seq: number, epoch: string | null = null): Promise<void> {
      await db.places.put({ id, seq, epoch })
    },
    async seqs(shelf: string, keys: readonly string[]): Promise<number[]> {
      return (await db.seqs.bulkGet(keys.map((k) => idOf(shelf, k)))).map((s) => s?.seq ?? 0)
    },
    /** 删除通知只有短编号，靠上一次存下的对应关系找到本机的长钥匙。 */
    async fullKey(shelf: string, key: string): Promise<string | undefined> {
      return (await db.seqs.get(idOf(shelf, key)))?.full
    },
    async setSeqs(shelf: string, list: readonly { key: string; seq: number }[], full?: ReadonlyMap<string, string>, digests?: ReadonlyMap<string, string>): Promise<void> {
      await db.transaction('rw', db.seqs, async () => {
        const bases = await db.seqs.bulkGet(list.map((r) => idOf(shelf, r.key)))
        await db.seqs.bulkPut(
          list.map(({ key, seq }, i) => {
            const base = bases[i]
            const digest = digests?.get(key)
            const previous = base?.digest === digest ? base?.previous : base?.digest
            const name = full?.get(key) ?? base?.full
            return { id: idOf(shelf, key), seq, ...(digest && { digest }), ...(previous && { previous }), ...(name && { full: name }) }
          }),
        )
      })
    },
    files: () => db.files.toArray(),
    removeFiles: (paths: string[]) => db.files.bulkDelete(paths),
    async putFiles(list: readonly Held[]): Promise<void> {
      await db.files.bulkPut([...list])
    },
    /** 服务器换了一份数据库，以前看到的都不算 */
    clearRows: () =>
      db.transaction('rw', db.places, db.seqs, async () => {
        await db.places.where('id').noneOf(['files', DEVICE]).delete()
        await db.seqs.toCollection().modify((s) => {
          s.seq = 0
          s.restoring = true
        })
      }),
    clearFiles: () =>
      db.transaction('rw', db.places, db.files, async () => {
        await db.places.delete('files')
        await db.files.toCollection().modify((f) => {
          f.seq = 0
          f.restoring = true
          f.baseline = f.file
        })
      }),
    /** 这台设备自己的号，第一次用时做一个。用量按设备分开记 */
    device: () =>
      db.transaction('rw', db.places, async () => {
        const known = (await db.places.get(DEVICE))?.epoch
        if (known) return known
        const made = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')
        await db.places.put({ id: DEVICE, seq: 0, epoch: made })
        return made
      }),
    close: () => db.close(),
  }
}
export type CloudTable = ReturnType<typeof createCloudTable>
