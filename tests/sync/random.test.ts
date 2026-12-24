import { type CollectionName, recordSchemas } from '@yuibook/shared'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { Refused } from '../../apps/server/src/auth/accounts.ts'
import { openDb } from '../../apps/server/src/db/index.ts'
import { recordsIn } from '../../apps/server/src/sync/records.ts'
import { createSync } from '../../apps/web/src/data/sync/engine.ts'
import { ServerTrouble } from '../../apps/web/src/data/sync/server.ts'
import { memoryDb, memoryTable } from './memory.ts'

/** 真的服务器代码和真的同步代码，中间的网络会断 */
type Fault = 'none' | 'before' | 'after'
function world(count: number, skews: number[]) {
  const db = openDb(':memory:')
  const records = recordsIn(db)
  let clock = 1_800_000_000_000
  const fault: { now: Fault } = { now: 'none' }
  const through = async <T>(work: () => T): Promise<T> => {
    const { now } = fault
    fault.now = 'none'
    if (now === 'before') throw new ServerTrouble('offline')
    let got: T
    try {
      got = work()
    } catch (e) {
      throw e instanceof Refused ? new ServerTrouble(e.problem) : e
    }
    // 服务器收到了，回答没有送到
    if (now === 'after') throw new ServerTrouble('offline')
    return JSON.parse(JSON.stringify(got)) as T
  }
  const devices = Array.from({ length: count }, (_, n) => {
    const local = memoryDb()
    const sync = createSync(local, memoryTable(), {
      pull: (epoch, after) => through(() => records.pull('me', after, epoch ?? undefined)),
      push: (epoch, changes) => through(() => records.push('me', epoch, JSON.parse(JSON.stringify(changes)), clock)),
    })
    return { local, sync, now: () => clock + (skews[n] ?? 0) }
  })
  return {
    db,
    devices,
    fault,
    tick: () => {
      clock += 1000
    },
    /** 全部联网，轮流同步，直到没有要交的 */
    async settle() {
      for (let round = 1; round <= 12; round++) {
        for (const d of devices) await d.sync.run()
        const left = await Promise.all(devices.map(async (d) => (await d.sync.waiting()) + Number(d.sync.seen() !== records.lastOf('me'))))
        if (left.every((n) => n === 0)) return round
      }
      throw new Error('一直同步不完')
    },
    /** 服务器上活着的记录 */
    onServer() {
      const { changes } = records.pull('me', 0)
      return Object.fromEntries(changes.flatMap((c) => (c.record ? [[`${c.collection}/${c.id}`, c.record]] : [])))
    },
  }
}
const flat = async (d: { local: ReturnType<typeof memoryDb> }) => Object.fromEntries(Object.entries(await d.local.load()).flatMap(([c, map]) => [...(map as ReadonlyMap<string, unknown>)].map(([id, r]) => [`${c}/${id}`, r])))
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))

const word = fc.constantFrom('甲', '乙', '丙', '丁')
/** 用户能做的几种修改 */
const makes: { [K in string]: (text: string) => { collection: CollectionName; change: (old: Record<string, unknown> | null) => object | null } } = {
  meaning: (text) => ({ collection: 'favorites', change: (old) => ({ ...(old ?? recordSchemas.favorites.parse({ id: 'x', updatedAt: 0, kind: 'word', lang: 'ja', text: '女', source: { from: 'own' }, createdAt: 1 })), meaning: text }) }),
  tag: (text) => ({ collection: 'favorites', change: (old) => old && { ...old, tags: [...new Set([...(old.tags as string[]), `t-${text}`])] } }),
  untag: (text) => ({ collection: 'favorites', change: (old) => old && { ...old, tags: (old.tags as string[]).filter((t) => t !== `t-${text}`) } }),
  note: (text) => ({ collection: 'notes', change: () => ({ v: 1, text }) }),
  tagName: (text) => ({ collection: 'tags', change: () => ({ v: 1, name: text, order: 0 }) }),
  read: (text) => ({ collection: 'progress', change: (old) => ({ v: 1, openedAt: 1, ...old, sentenceId: text, readAt: 1 }) }),
  title: (text) => ({ collection: 'books', change: (old) => ({ ...(old ?? recordSchemas.books.parse({ id: 'x', updatedAt: 0, title: '', lang: 'ja', explainLang: 'zh-Hans', chapters: [], look: { seed: ['#000', null, null], shape: 'arch' }, cover: { kind: 'title' }, addedAt: 1 })), title: text }) }),
  edit: (text) => ({ collection: 'edits', change: () => ({ v: 1, bookId: 'b', sentenceId: `s-${text}`, covers: ['s-甲', `s-${text}`], pieces: [] }) }),
}
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ do: fc.constant('edit' as const), device: fc.nat(2), what: fc.constantFrom(...Object.keys(makes)), id: fc.constantFrom('1', '2'), text: word }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('remove' as const), device: fc.nat(2), collection: fc.constantFrom<CollectionName>('favorites', 'notes', 'tags', 'books', 'edits'), id: fc.constantFrom('1', '2') }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('sync' as const), device: fc.nat(2), pull: fc.boolean(), fault: fc.constantFrom<Fault>('none', 'none', 'before', 'after') }) },
)

describe('几台设备随便改、随便断网', () => {
  test('最后每台设备和服务器都一样，而且很快就停下来', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), fc.integer({ min: 2, max: 3 }), fc.array(fc.constantFrom(0, 0, -3600_000, 7200_000), { minLength: 3, maxLength: 3 }), async (steps, count, skews) => {
        const w = world(count, skews)
        try {
          for (const s of steps) {
            w.tick()
            const d = w.devices[s.device % count] as (typeof w.devices)[number]
            if (s.do === 'sync') {
              w.fault.now = s.fault
              await d.sync.run(s.pull).catch((e) => {
                if (!(e instanceof ServerTrouble) || e.trouble !== 'offline') throw e
              })
              w.fault.now = 'none'
            } else if (s.do === 'remove') d.local.edit(s.collection, s.id, () => null, d.now())
            else {
              const { collection, change } = (makes[s.what] as (typeof makes)[string])(s.text)
              d.local.edit(
                collection,
                s.id,
                (old) => {
                  const next = change(old) as Record<string, unknown> | null
                  return next && 'readAt' in next ? { ...next, readAt: d.now() } : next
                },
                d.now(),
              )
            }
          }
          w.tick()
          expect(await w.settle()).toBeLessThanOrEqual(6)
          const server = w.onServer()
          for (const d of w.devices) expect(plain(await flat(d))).toEqual(server)
          // 放在一起也对：没有同名的标签
          const names = Object.entries(server).flatMap(([k, r]) => (k.startsWith('tags/') ? [r.name] : []))
          expect(new Set(names).size).toBe(names.length)
        } finally {
          w.db.close()
        }
      }),
      { numRuns: process.env.YUI_SYNC_STRESS ? 2000 : 400 },
    )
  }, 60_000)

  test('谁写的笔记都不丢：各写各的，不管按什么顺序同步', async () => {
    await fc.assert(
      fc.asyncProperty(fc.shuffledSubarray([0, 1, 2], { minLength: 3 }), fc.array(fc.tuple(fc.nat(2), fc.boolean()), { maxLength: 8 }), fc.boolean(), async (order, syncs, shared) => {
        const w = world(3, [0, -3600_000, 7200_000])
        try {
          if (shared) {
            w.devices[0]?.local.edit('notes', 'n', () => ({ v: 1, text: '原来' }), 5)
            await w.settle()
          }
          for (const n of order) {
            w.tick()
            const d = w.devices[n] as (typeof w.devices)[number]
            d.local.edit('notes', 'n', (old: { others?: string[] } | null) => ({ v: 1, ...old, text: `第 ${n} 台写的` }), d.now())
          }
          for (const [n, pull] of syncs) await w.devices[n]?.sync.run(pull)
          await w.settle()
          const note = w.onServer()['notes/n'] as { text: string; others?: string[] }
          expect([note.text, ...(note.others ?? [])].sort()).toEqual(['第 0 台写的', '第 1 台写的', '第 2 台写的'])
        } finally {
          w.db.close()
        }
      }),
      { numRuns: process.env.YUI_SYNC_STRESS ? 2000 : 200 },
    )
  }, 60_000)
})
