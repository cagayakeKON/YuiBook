import type Dexie from 'dexie'
import type { DBCore, DBCoreMutateRequest, DBCoreTable } from 'dexie'

/** 改过、还没有交到服务器的一项。同一项改几次只有一行 */
export interface Unsent {
  id: string
  table: string
  key: string
  /** 每改一次换一个。交的时候又改了，就对不上，还要再交 */
  mark: number
}
export const unsentId = (table: string, key: string): string => `${table}/${key}`
export const unsentOf = (table: string, key: string): Unsent => ({ id: unsentId(table, key), table, key, mark: Math.random() })

/**
 * 这几张表里不管从哪里改了什么，都在同一次写入里记一行：要么都在，要么都不在。
 * 写在数据库这一层，以后加了新的写法也不会漏。
 */
export function rememberUnsent(db: Dexie, tables: readonly string[]): void {
  const watch = (core: DBCore, name: string, table: DBCoreTable): DBCoreTable => {
    const keysOf = (req: DBCoreMutateRequest): PromiseLike<string[]> | string[] => {
      if (req.type === 'deleteRange') return table.query({ trans: req.trans, values: false, query: { index: table.schema.primaryKey, range: req.range } }).then(({ result }) => result as string[])
      if (req.type === 'delete') return req.keys as string[]
      return req.values.map((v) => table.schema.primaryKey.extractKey?.(v) as string)
    }
    const change = (req: DBCoreMutateRequest, keys: string[]) => table.mutate(req).then((done) => (keys.length ? core.table('unsent').mutate({ type: 'put', trans: req.trans, values: keys.map((key) => unsentOf(name, key)) }) : Promise.resolve()).then(() => done))
    return {
      ...table,
      mutate(req) {
        const keys = keysOf(req)
        return (Array.isArray(keys) ? change(req, keys) : keys.then((found) => change(req, found))) as ReturnType<DBCoreTable['mutate']>
      },
    }
  }
  db.use({
    stack: 'dbcore',
    name: 'unsent',
    create: (core) => ({
      ...core,
      transaction: (stores, mode, options) => core.transaction(mode === 'readwrite' && stores.some((s) => tables.includes(s)) ? [...new Set([...stores, 'unsent'])] : stores, mode, options),
      table: (name) => (tables.includes(name) ? watch(core, name, core.table(name)) : core.table(name)),
    }),
  })
}
