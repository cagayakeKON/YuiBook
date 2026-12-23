import type { CollectionName, RecordOf } from '@yuibook/shared'
import { recordSchemas } from '@yuibook/shared'
import { createRxDatabase, type RxCollection, type RxJsonSchema, type RxStorage } from 'rxdb/plugins/core'

/**
 * 用户的数据存在 RxDB 里，以后的同步也从这里接。
 * 字段的格式由 shared 里的 zod 管，这里只登记主键和更新时间。
 */
const NAMES = Object.keys(recordSchemas) as CollectionName[]
const schema: RxJsonSchema<{ id: string; updatedAt: number }> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: { id: { type: 'string', maxLength: 200 }, updatedAt: { type: 'number' } },
  required: ['id', 'updatedAt'],
}

export type Write = { [K in CollectionName]: { collection: K; id: string; record: RecordOf[K] | null } }[CollectionName]
export type Records = { [K in CollectionName]: ReadonlyMap<string, RecordOf[K]> }

export interface Database {
  load(): Promise<Records>
  save(writes: Write[]): Promise<void>
  /** 别的标签页（以后还有同步）改了数据 */
  onChange(listener: (write: Write) => void): () => void
  close(): Promise<void>
}

export const emptyRecords = (): Records => Object.fromEntries(NAMES.map((n) => [n, new Map()])) as unknown as Records

export async function openDatabase(name: string, storage: RxStorage<unknown, unknown>): Promise<Database> {
  const db = await createRxDatabase({ name, storage, multiInstance: true, closeDuplicates: true })
  await db.addCollections(Object.fromEntries(NAMES.map((n) => [n, { schema }])))
  const at = (n: CollectionName) => db.collections[n] as unknown as RxCollection<{ id: string; updatedAt: number }>
  return {
    async load() {
      const all = await Promise.all(
        NAMES.map(async (n) => {
          const docs = await at(n).find().exec()
          return [n, new Map(docs.map((d) => [d.id, d.toMutableJSON()]))] as const
        }),
      )
      return Object.fromEntries(all) as unknown as Records
    },
    async save(writes) {
      for (const n of NAMES) {
        const mine = writes.filter((w) => w.collection === n)
        const kept = mine.flatMap((w) => (w.record ? [w.record] : []))
        const gone = mine.filter((w) => !w.record).map((w) => w.id)
        if (kept.length) {
          const { error } = await at(n).bulkUpsert(kept)
          if (error.length) throw new Error('storage.write')
        }
        if (gone.length) await at(n).bulkRemove(gone)
      }
    },
    onChange(listener) {
      const subs = NAMES.map((n) =>
        at(n).$.subscribe((e) => {
          const record = e.operation === 'DELETE' ? null : e.documentData
          listener({ collection: n, id: e.documentId, record } as unknown as Write)
        }),
      )
      return () => {
        for (const s of subs) s.unsubscribe()
      }
    },
    close: () => db.close().then(() => undefined),
  }
}
