import { liveQuery } from 'dexie'
import { handleFailure } from '../../errors.ts'
import { Files } from '../content/files.ts'
import { watchFailed } from '../notices.ts'
import type { AnswerRow, ExplainRow } from './row.ts'

export * from './row.ts'

/** 一本书的解释有多少 */
export interface Written {
  /** null 是词条和查询 */
  bookId: string | null
  count: number
  bytes: number
  cost: number
}
export interface ExplainTable {
  get(key: string): Promise<ExplainRow | undefined>
  /** 钥匙以这几个字开头的 */
  under(prefix: string): Promise<ExplainRow[]>
  /** 每次变了都告诉现在有哪些钥匙，别的标签页里变的也算 */
  watch(prefix: string, listener: (keys: string[]) => void): () => void
  /** 存几句。返回换回原来那几份的函数 */
  put(rows: readonly ExplainRow[]): Promise<() => Promise<void>>
  /** 最近做的几句，用来估多少钱 */
  recent(count: number): Promise<ExplainRow[]>
  /** 一本书的全部删掉 */
  removeBook(bookId: string): Promise<void>
  /** 存了、换回、删掉了哪几行，别的标签页里的也算 */
  onChange(listener: (change: Change) => void): () => void
  /** 从别的设备来了几句，告诉画面 */
  arrived(change: Change): void
  answer(key: string): Promise<AnswerRow | undefined>
  /** 钥匙以这几个字开头的词条和查询 */
  answers(prefix: string): Promise<AnswerRow[]>
  /** 存了、改了都告诉，别的标签页里的也算 */
  watchAnswers(prefix: string, listener: (rows: AnswerRow[]) => void): () => void
  /** 一起存。返回换回原来那几份的函数 */
  putAnswers(rows: readonly AnswerRow[]): Promise<() => Promise<void>>
  /** 只改这几项。没有这一行就用 fresh 新建 */
  changeAnswer(key: string, change: (row: AnswerRow) => Partial<AnswerRow>, fresh: AnswerRow): Promise<void>
  /** 词条和查询全部删掉 */
  removeAnswers(): Promise<void>
  sizes(): Promise<Written[]>
}
export interface Change {
  put: ExplainRow[]
  /** 去掉了的钥匙 */
  gone: string[]
}

/** 在硬盘上大约多大。不用很准 */
const sizeOf = (row: object): number => JSON.stringify(row).length * 2

export function createExplainTable(name: string): ExplainTable {
  const db = new Files(name)
  const listeners = new Set<(change: Change) => void>()
  const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${name}.explains`)
  // 测试时不要因为它一直不结束
  ;(others as { unref?(): void } | null)?.unref?.()
  const hear = (change: Change) => {
    for (const f of listeners) f(change)
  }
  others?.addEventListener('message', ({ data }: MessageEvent<Change>) => hear(data))
  const tell = (change: Change) => {
    hear(change)
    others?.postMessage(change)
  }
  return {
    get: (key) => db.explains.get(key),
    under: (prefix) => db.explains.where('key').startsWith(prefix).toArray(),
    watch(prefix, listener) {
      const { unsubscribe } = liveQuery(() => db.explains.where('key').startsWith(prefix).primaryKeys()).subscribe({ next: listener, error: watchFailed })
      return unsubscribe
    },
    async put(rows) {
      const old = await db.transaction('rw', db.explains, async () => {
        const before = await db.explains.bulkGet(rows.map((r) => r.key))
        await db.explains.bulkPut([...rows])
        return before
      })
      tell({ put: [...rows], gone: [] })
      return async () => {
        const change: Change = { put: old.filter((r) => r !== undefined), gone: rows.filter((_, i) => !old[i]).map((r) => r.key) }
        await db.transaction('rw', db.explains, async () => {
          await db.explains.bulkPut(change.put)
          await db.explains.bulkDelete(change.gone)
        })
        tell(change)
      }
    },
    recent: (count) => db.explains.orderBy('madeAt').reverse().limit(count).toArray(),
    async removeBook(bookId) {
      const found = db.explains.where('key').startsWith(`${bookId}/`)
      const gone = await found.primaryKeys()
      await db.explains.bulkDelete(gone)
      tell({ put: [], gone })
    },
    onChange(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    arrived: tell,
    answer: (key) => db.answers.get(key),
    answers: (prefix) => db.answers.where('key').startsWith(prefix).toArray(),
    watchAnswers(prefix, listener) {
      // 空数组会触发付费查询。失败时保留原状态并提示。
      const { unsubscribe } = liveQuery(() => db.answers.where('key').startsWith(prefix).toArray()).subscribe({
        next: listener,
        error: (error) => handleFailure(error, { area: 'storage', code: 'storage.read', level: 'error' }),
      })
      return unsubscribe
    },
    putAnswers: (rows) =>
      db.transaction('rw', db.answers, async () => {
        const old = await db.answers.bulkGet(rows.map((r) => r.key))
        await db.answers.bulkPut([...rows])
        return () =>
          db.transaction('rw', db.answers, async () => {
            await db.answers.bulkPut(old.filter((r) => r !== undefined))
            await db.answers.bulkDelete(rows.filter((_, i) => !old[i]).map((r) => r.key))
          })
      }),
    changeAnswer: (key, change, fresh) =>
      db.transaction('rw', db.answers, async () => {
        const old = (await db.answers.get(key)) ?? fresh
        await db.answers.put({ ...old, ...change(old), key })
      }),
    removeAnswers: () => db.answers.clear(),
    async sizes() {
      const all = new Map<string | null, Written>()
      const add = (bookId: string | null, row: { cost: number }) => {
        const sum = all.get(bookId) ?? { bookId, count: 0, bytes: 0, cost: 0 }
        all.set(bookId, { bookId, count: sum.count + 1, bytes: sum.bytes + sizeOf(row), cost: sum.cost + row.cost })
      }
      await db.explains.each((row) => add(row.bookId, row))
      await db.answers.each((row) => add(null, row))
      return [...all.values()].sort((a, b) => b.bytes - a.bytes)
    },
  }
}
