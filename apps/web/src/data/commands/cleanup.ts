import { cloud } from '../content/cloud.ts'
import { CONTENT_DB, Files } from '../content/files.ts'
import type { Change } from '../explains/index.ts'
import { SENTENCES, WORDS } from '../sounds/index.ts'
import { accountHere } from '../space.ts'
import type { DataStore } from '../store.ts'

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
  const erase = async (bookId: string | null, kind: 'speech' | 'explain' | 'both' = 'both', pending?: { r: Pending; discard: boolean }) => {
    const prefix = bookId === null ? WORDS : `${SENTENCES + bookId}/`
    const gone = await db.transaction('rw', [db.cleanup, db.explains, db.sounds, db.files, db.answers], async () => {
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
        await db.files.bulkDelete([...new Set([...paths, ...cloud.under('answers/')])])
        return []
      }
      const ids = await db.explains.where('key').startsWith(`${bookId}/`).primaryKeys()
      await db.explains.bulkDelete(ids)
      return ids
    })
    if (gone === null) return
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
    const clear = () => erase(r.bookId, 'both', { r, discard })
    if (discard && current(r)) await whenReady(r.bookId, clear)
    else await clear()
  }
  return {
    erase,
    onSpeechCleared(listener: (prefix: string) => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    async clear(bookId: string | null, kind: 'speech' | 'explain') {
      await whenReady(bookId, () => erase(bookId, kind))
    },
    defer(bookId: string, failed: () => void) {
      const removedAt = store.getState().records.books.get(bookId)?.removedAt
      if (removedAt == null) throw new Error('book.present')
      const r = { bookId, removedAt }
      const { promise, resolve } = Promise.withResolvers<boolean>()
      if (!navigator.locks) {
        // 无法确认别页是否还有撤销机会，只处理本页明确放弃的那一次。
        void promise
          .then(async (discard) => {
            if (!discard) return
            await store.confirmed()
            if (!current(r)) return
            await db.cleanup.put(r)
            await finish(r, true)
          })
          .catch(failed)
      } else
        void navigator.locks
          .request(key(r), async () => {
            await store.confirmed()
            if (!current(r)) return
            await db.cleanup.put(r)
            await finish(r, await promise)
          })
          .catch(failed)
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
