import { type CollectionName, merge, type RecordOf, recordSchemas, sameContent } from '@yuibook/shared'
import { createRxDatabase, type RxCollection, type RxDocumentData, type RxJsonSchema, type RxStorage } from 'rxdb/plugins/core'

/**
 * 用户的数据存在 RxDB 里，以后的同步也从这里接。
 * 字段的格式由 shared 里的 zod 管，这里只登记主键和更新时间。
 */
const NAMES = Object.keys(recordSchemas) as CollectionName[]
interface Stored {
  id: string
  updatedAt: number
}
const schema: RxJsonSchema<Stored> = {
  version: 0,
  primaryKey: 'id',
  type: 'object',
  properties: { id: { type: 'string', maxLength: 200 }, updatedAt: { type: 'number' } },
  required: ['id', 'updatedAt'],
}

/** at 是什么时候改的。删掉的没有记录可以写时间，所以写在外面 */
export type Write = { [K in CollectionName]: { collection: K; id: string; record: RecordOf[K] | null; at?: number } }[CollectionName]
/** 要存的一条。base 是改之前看到的样子：库里的不是它，就是别处也改了 */
export type Change = Write & { base: RecordOf[CollectionName] | null }
export type Key = Pick<Write, 'collection' | 'id'>
export type Records = { [K in CollectionName]: ReadonlyMap<string, RecordOf[K]> }

export interface Database {
  load(): Promise<Records>
  /** 库里的已经被别处改过，就先合并再存 */
  save(changes: Change[]): Promise<void>
  /** 这几条现在在库里是什么样子 */
  read(keys: Key[]): Promise<Write[]>
  /** 库里有变化：自己存的、别的标签页存的，以后还有同步来的 */
  onChange(listener: (write: Write) => void): () => void
  close(): Promise<void>
}

export const emptyRecords = (): Records => Object.fromEntries(NAMES.map((n) => [n, new Map()])) as unknown as Records

/** 去掉 RxDB 自己加的那几项（_rev、_meta……），不然和内存里的永远对不上 */
const clean = (doc: RxDocumentData<Stored>): RecordOf[CollectionName] => Object.fromEntries(Object.entries(doc).filter(([k]) => !k.startsWith('_'))) as unknown as RecordOf[CollectionName]
const readDoc = (doc: RxDocumentData<Stored>) => ({ record: doc._deleted ? null : clean(doc), at: doc.updatedAt })
/** 刚写进去又被别处抢先，最多再合并这么多次 */
const TURNS = 20

export async function openDatabase(name: string, storage: RxStorage<unknown, unknown>): Promise<Database> {
  const db = await createRxDatabase({ name, storage, multiInstance: true, closeDuplicates: true })
  await db.addCollections(Object.fromEntries(NAMES.map((n) => [n, { schema }])))
  const at = (n: CollectionName) => db.collections[n] as unknown as RxCollection<Stored>
  const find = async (n: CollectionName, ids: string[]) => new Map((await at(n).storageInstance.findDocumentsById(ids, true)).map((d) => [d.id, d]))

  async function saveInto(n: CollectionName, changes: Change[]) {
    let left = changes
    for (let turn = 0; left.length; turn++) {
      if (turn === TURNS) throw new Error('storage.write')
      const found = await find(
        n,
        left.map((c) => c.id),
      )
      const rows = left.flatMap(({ id, base, record, at = Date.now() }) => {
        const previous = found.get(id)
        const stored = previous && readDoc(previous)
        const mine = { record, at: record?.updatedAt ?? at }
        const next = !stored || sameContent(stored.record, base) ? mine : merge(n, { record: base, at: base?.updatedAt ?? 0 }, mine, stored)
        // 本来就没有的，不用再删一次
        if (!next.record && !stored?.record) return []
        // 删掉的只留编号和时间，不留内容
        const document = { ...(next.record ?? { id }), id, updatedAt: next.at, _deleted: !next.record, _attachments: {}, _meta: { lwt: 1 }, _rev: '', ...(previous && { _meta: previous._meta, _rev: previous._rev }) }
        return [{ ...(previous && { previous }), document }]
      })
      // 比过以后、写进去以前，别的标签页又写了，库里的版本对不上，会退回来
      const { error } = rows.length ? await at(n).storageInstance.bulkWrite(rows, 'save') : { error: [] }
      if (error.some((e) => e.status !== 409)) throw new Error('storage.write')
      const again = new Set(error.map((e) => e.documentId))
      left = left.filter((c) => again.has(c.id))
    }
  }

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
    async save(changes) {
      for (const n of NAMES) {
        const mine = changes.filter((c) => c.collection === n)
        if (mine.length) await saveInto(n, mine)
      }
    },
    async read(keys) {
      const all = await Promise.all(
        [...new Set(keys.map((k) => k.collection))].map(async (n) => {
          const ids = keys.filter((k) => k.collection === n).map((k) => k.id)
          const found = await find(n, ids)
          return ids.map((id) => {
            const doc = found.get(id)
            return { collection: n, id, ...(doc ? readDoc(doc) : { record: null }) } as Write
          })
        }),
      )
      return all.flat()
    },
    onChange(listener) {
      const subs = NAMES.map((n) => at(n).$.subscribe((e) => listener({ collection: n, id: e.documentId, ...readDoc(e.documentData as RxDocumentData<Stored>) } as Write)))
      return () => {
        for (const s of subs) s.unsubscribe()
      }
    },
    close: () => db.close().then(() => undefined),
  }
}
