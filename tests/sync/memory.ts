import { type CollectionName, merge, type RecordOf, sameContent } from '@yuibook/shared'
import { type Change, type Database, emptyRecords, type Key, type Records, type Write } from '../../apps/web/src/data/db/index.ts'
import type { Base, Progress, SyncTable } from '../../apps/web/src/data/sync/table.ts'

/** 随机测试要开上千次，用内存里的，规则和 data/db 一样。真的数据库在 devices.test.ts 里试 */
export function memoryDb(): Database & { edit(collection: CollectionName, id: string, change: (old: never) => object | null, now: number): void } {
  const rows = new Map<string, Write & { at: number }>()
  const ears = new Set<(w: Write) => void>()
  const keyOf = (w: Key) => `${w.collection}/${w.id}`
  const put = (w: Write & { at: number }) => {
    rows.set(keyOf(w), structuredClone(w))
    for (const f of ears) f(w)
  }
  return {
    async load() {
      const all = emptyRecords() as unknown as Record<string, Map<string, unknown>>
      for (const w of rows.values()) if (w.record) all[w.collection]?.set(w.id, structuredClone(w.record))
      return all as unknown as Records
    },
    async save(changes: Change[]) {
      for (const c of changes) {
        const old = rows.get(keyOf(c))
        const mine = { record: c.record, at: c.record?.updatedAt ?? c.at ?? 0 }
        const next = !old || sameContent(old.record, c.base) ? mine : merge(c.collection, { record: c.base, at: c.base?.updatedAt ?? 0 } as never, mine as never, old as never)
        if (next.record || old?.record) put({ collection: c.collection, id: c.id, record: next.record, at: next.at } as Write & { at: number })
      }
    },
    read: async (keys) => keys.map((k) => structuredClone(rows.get(keyOf(k))) ?? ({ collection: k.collection, id: k.id, record: null } as Write)),
    onChange(listener) {
      ears.add(listener)
      return () => void ears.delete(listener)
    },
    close: async () => undefined,
    /** 用户改了一下：时间和应用里一样，总比改之前的晚 */
    edit(collection, id, change, now) {
      const old = rows.get(`${collection}/${id}`)
      const record = change(structuredClone(old?.record ?? null) as never)
      if (!record && !old?.record) return
      const at = Math.max(now, (old?.record?.updatedAt ?? 0) + 1)
      put({ collection, id, at, record: record && ({ ...record, id, updatedAt: at } as RecordOf[CollectionName]) } as Write & { at: number })
    },
  }
}
export function memoryTable(): SyncTable {
  const bases = new Map<string, Base>()
  const nothing: Progress = { epoch: null, seq: 0, format: '', syncedAt: null }
  let now = nothing
  return {
    progress: async () => now,
    async advance(change) {
      now = { ...now, ...change }
    },
    find: async (keys) => new Map(keys.flatMap((k) => (bases.has(k) ? [[k, structuredClone(bases.get(k)) as Base]] : []))),
    all: async () => structuredClone(bases),
    async put(list) {
      for (const b of list) bases.set(b.key, structuredClone(b))
    },
    async restart() {
      for (const b of bases.values()) b.seq = 0
      now = nothing
    },
  }
}
