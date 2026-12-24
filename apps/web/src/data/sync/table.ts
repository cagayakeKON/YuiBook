import type { RecordChange } from '@yuibook/shared'
import Dexie, { type Table } from 'dexie'

/**
 * 服务器上每一条现在是什么样子，我们上次看到的。
 * 本机的和它不一样，就是还没有交上去；两边都改了时，靠它知道每一项是谁改的。
 */
export interface Base extends RecordChange {
  key: string
  /** 比这个应用新的格式，看不懂。不显示，也不拿本机的去盖掉它 */
  locked?: true
}
export interface Progress {
  /** 服务器那份数据库的编号。还没有同步过是 null */
  epoch: string | null
  /** 同步到第几号 */
  seq: number
  /** 上次同步时应用认得哪些格式。应用更新以后认得的多了，要从头拉一遍 */
  format: string
  /** 上次全部同步好是什么时候 */
  syncedAt: number | null
}
const NOTHING: Progress = { epoch: null, seq: 0, format: '', syncedAt: null }

export interface SyncTable {
  progress(): Promise<Progress>
  advance(change: Partial<Progress>): Promise<void>
  find(keys: string[]): Promise<Map<string, Base>>
  all(): Promise<Map<string, Base>>
  put(bases: Base[]): Promise<void>
  /** 换过数据库，序号作废。保留上次见过的内容和删除时间，直到和备份比过。 */
  restart(): Promise<void>
}

class Bases extends Dexie {
  bases!: Table<Base, string>
  progress!: Table<Progress & { id: string }, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ bases: 'key', progress: 'id' })
  }
}
const ID = 'now'
export function createSyncTable(name: string): SyncTable {
  const db = new Bases(name)
  const byKey = (list: (Base | undefined)[]) => new Map(list.flatMap((b) => (b ? [[b.key, b] as const] : [])))
  const progress = async (): Promise<Progress> => {
    const { id: _, ...found } = (await db.progress.get(ID)) ?? { id: ID, ...NOTHING }
    return found
  }
  return {
    progress,
    advance: (change) =>
      db.transaction('rw', db.progress, async () => {
        await db.progress.put({ ...(await progress()), ...change, id: ID })
      }),
    find: async (keys) => byKey(await db.bases.bulkGet(keys)),
    all: async () => byKey(await db.bases.toArray()),
    async put(bases) {
      await db.bases.bulkPut(bases)
    },
    restart: () =>
      db.transaction('rw', db.bases, db.progress, async () => {
        await db.bases.toCollection().modify({ seq: 0 })
        await db.progress.clear()
      }),
  }
}
