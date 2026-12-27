import { hash } from '@yuibook/shared'
import { cloud } from '../content/cloud.ts'
import { CONTENT_DB, Files } from '../content/files.ts'
import type { Change } from '../explains/index.ts'
import { SENTENCES, WORDS } from '../sounds/index.ts'
import { accountHere, movedElsewhere } from '../space.ts'
import type { DataStore } from '../store.ts'
import { cleanablePictures } from './pictures.ts'

type Kind = 'speech' | 'explain'
interface Scope {
  count: number
  cost: number
  pictures: number
  /** 仅在两次核实之间保留，不能进日志。 */
  stamp: string
}

type Pending = { bookId: string; removedAt: number }
const key = (r: Pending) => `${CONTENT_DB}/cleanup/${r.bookId}/${r.removedAt}`
/** 同一设备的其他标签页重开时不能清掉这一页还能撤销的内容。 */
export function createCleanup(store: DataStore, tell: (change: Change) => void, db = new Files(CONTENT_DB)) {
  // 只广播同一套存储中被清理的范围，其他页面可以丢掉自己的朗读缓存。
  const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${db.name}.speech.cleanup`)
  ;(others as { unref?(): void } | null)?.unref?.()
  const listeners = new Set<(prefix: string) => void>()
  const notify = (prefix: string) => {
    for (const listener of listeners) listener(prefix)
  }
  others?.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (typeof data === 'string' && (data === WORDS || data.startsWith(SENTENCES))) notify(data)
  })
  const current = (r: Pending) => store.getState().records.books.get(r.bookId)?.removedAt === r.removedAt
  const scope = async (bookId: string | null, kind: Kind): Promise<Scope> => {
    const ids: string[] = []
    let cost = 0
    const add = (r: { key: string; madeAt: number; cost: number; file?: string }) => {
      ids.push(JSON.stringify([hash(r.key), r.madeAt, r.cost, hash(JSON.stringify(r))]))
      cost += r.cost
    }
    let pictures: string[] = []
    if (kind === 'speech')
      await db.sounds
        .where('key')
        .startsWith(bookId === null ? WORDS : `${SENTENCES + bookId}/`)
        .each(add)
    else if (bookId !== null) await db.explains.where('key').startsWith(`${bookId}/`).each(add)
    else {
      await db.answers.each(add)
      const paths = await db.files.where('path').startsWith('answers/').primaryKeys()
      pictures = cleanablePictures(store.getState(), [...paths, ...cloud.under('answers/')]).sort()
    }
    if (movedElsewhere()) throw new Error('space.changed')
    const stamp = JSON.stringify([accountHere()?.id ?? null, bookId, kind, ids, pictures])
    return { count: ids.length, cost, pictures: pictures.length, stamp }
  }
  const erase = async (bookId: string | null, kind: Kind | 'both' = 'both', pending?: { r: Pending; discard: boolean }, expected?: Scope): Promise<Scope | undefined> => {
    let changed: Scope | undefined
    const prefix = bookId === null ? WORDS : `${SENTENCES + bookId}/`
    const gone = await db.transaction('rw', [db.cleanup, db.explains, db.sounds, db.files, db.answers], async () => {
      if (expected && kind !== 'both') {
        // 重读和删除在同一次写事务内，不能在用户确认之后多删刚到的记录。
        const now = await scope(bookId, kind)
        if (now.stamp !== expected.stamp) {
          changed = now
          return null
        }
      }
      if (pending) {
        const { r, discard } = pending
        if ((await db.cleanup.get(r.bookId))?.removedAt !== r.removedAt) return null
        await db.cleanup.delete(r.bookId)
        if (!discard || !current(r)) return null
      }
      if (kind !== 'explain') {
        const sounds = await db.sounds.where('key').startsWith(prefix).toArray()
        await db.sounds.bulkDelete(sounds.map((s) => s.key))
        for (const path of new Set(sounds.map((s) => s.file))) if (path && !(await db.sounds.where('file').equals(path).count())) await db.files.delete(path)
      }
      if (kind === 'speech') return []
      if (bookId === null) {
        await db.answers.clear()
        const paths = await db.files.where('path').startsWith('answers/').primaryKeys()
        await db.files.bulkDelete(cleanablePictures(store.getState(), [...paths, ...cloud.under('answers/')]))
        return []
      }
      const ids = await db.explains.where('key').startsWith(`${bookId}/`).primaryKeys()
      await db.explains.bulkDelete(ids)
      return ids
    })
    if (gone === null) return changed
    if (kind !== 'explain') {
      notify(prefix)
      others?.postMessage(prefix)
    }
    if (gone.length) tell({ put: [], gone })
  }
  const whenReady = async (bookId: string | null, job: () => Promise<void>) => {
    if (cloud.forCleanup) return cloud.forCleanup(bookId, job)
    if (accountHere()) throw new Error('sync.pending')
    return job()
  }
  const finish = async (r: Pending, discard: boolean) => {
    await store.confirmed()
    const clear = async () => {
      await erase(r.bookId, 'both', { r, discard })
    }
    if (discard && current(r)) await whenReady(r.bookId, clear)
    else await clear()
  }
  return {
    erase,
    onSpeechCleared(listener: (prefix: string) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    async preview(bookId: string | null, kind: Kind) {
      let value: Scope | undefined
      await whenReady(bookId, async () => {
        value = await db.transaction('r', [db.explains, db.sounds, db.files, db.answers], () => scope(bookId, kind))
      })
      if (!value) throw new Error('sync.pending')
      return value as Scope
    },
    async clear(bookId: string | null, kind: Kind, expected?: Scope): Promise<Scope | undefined> {
      let changed: Scope | undefined
      await whenReady(bookId, async () => {
        changed = await erase(bookId, kind, undefined, expected)
      })
      return changed
    },
    defer(bookId: string, failed: (error: unknown) => void) {
      const removedAt = store.getState().records.books.get(bookId)?.removedAt
      if (removedAt == null) throw new Error('book.present')
      const r = { bookId, removedAt }
      const { promise, resolve } = Promise.withResolvers<boolean>()
      const register = async () => {
        await store.confirmed()
        if (!current(r)) return
        await db.cleanup.put(r)
        await finish(r, await promise)
      }
      // 没有跨页锁时，只处理本页明确放弃的那一次。
      const defer = async () => {
        if (navigator.locks) await navigator.locks.request(key(r), register)
        else if (await promise) await register()
      }
      void defer().catch((error: unknown) => {
        // 保存失败由保存队列提示和重试，不能再报一次清理失败。
        if (!(error instanceof Error && error.message === 'storage.unsaved')) failed(error)
      })
      return { cancel: () => resolve(false), discard: () => resolve(true) }
    },
    async resume() {
      if (!navigator.locks) return
      for (const r of await db.cleanup.toArray()) {
        await navigator.locks.request(key(r), { ifAvailable: true }, async (lock) => {
          if (lock) await finish(r, true)
        })
      }
    },
  }
}
