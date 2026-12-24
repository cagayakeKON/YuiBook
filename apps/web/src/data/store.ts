import type { CollectionName } from '@yuibook/shared'
import { chapterOf } from '@yuibook/shared'
import { createStore } from 'zustand/vanilla'
import type { BookContent, ContentStore } from './content/index.ts'
import { type Database, emptyRecords, type Records, type Write } from './db/index.ts'
import type { Change } from './explains/index.ts'
import { type ExplainRow, sentenceIn } from './explains/row.ts'
import { createLibraryBuilder, indexLibrary, type Library } from './library.ts'

export interface DataState {
  records: Records
  content: ReadonlyMap<string, BookContent>
  library: Library
}

export type DataStore = ReturnType<typeof createDataStore>

/**
 * 数据的唯一出口：画面从内存里读，写的时候先改内存再存盘，所以点一下马上有反应。
 * 只有 data/commands 能写。
 */
export function createDataStore() {
  const build = createLibraryBuilder()
  const store = createStore<DataState>(() => ({ records: emptyRecords(), content: new Map(), library: indexLibrary([]) }))
  let db: Database | null = null
  let queue: Promise<void> = Promise.resolve()
  /** 正在存盘的记录。存完之前不理会数据库传回来的旧值 */
  const pending = new Map<string, number>()
  const failed = new Set<(error: unknown) => void>()
  /** 正在读的章，同一章不读两次 */
  const reading = new Map<string, Promise<void>>()

  const keyOf = (w: { collection: CollectionName; id: string }) => `${w.collection}/${w.id}`
  function apply(writes: Write[]) {
    if (!writes.length) return
    const { records, content } = store.getState()
    const next = { ...records } as Record<CollectionName, Map<string, unknown>>
    for (const name of new Set(writes.map((w) => w.collection))) next[name] = new Map(records[name] as ReadonlyMap<string, unknown>)
    for (const w of writes) {
      if (w.record) next[w.collection].set(w.id, w.record)
      else next[w.collection].delete(w.id)
    }
    const updated = next as unknown as Records
    store.setState({ records: updated, library: build(updated, content) })
  }

  return {
    ...store,
    async open(database: Database) {
      db = database
      const records = await database.load()
      store.setState({ records, library: build(records, store.getState().content) })
      database.onChange((w) => {
        if (!pending.has(keyOf(w))) apply([w])
      })
    },
    write(writes: Write[]) {
      apply(writes)
      if (!db) return
      for (const w of writes) pending.set(keyOf(w), (pending.get(keyOf(w)) ?? 0) + 1)
      const target = db
      queue = queue
        .then(() => target.save(writes))
        .catch((error) => {
          for (const f of failed) f(error)
        })
        .finally(() => {
          for (const w of writes) {
            const n = (pending.get(keyOf(w)) ?? 1) - 1
            if (n) pending.set(keyOf(w), n)
            else pending.delete(keyOf(w))
          }
        })
    },
    setContent(entries: [string, BookContent][]) {
      const content = new Map([...store.getState().content, ...entries])
      store.setState({ content, library: build(store.getState().records, content) })
    },
    /** 有几句刚解释好，或者换回了原来的。没有读进来的章不用管，读的时候会一起读出来 */
    applyExplains({ put, gone }: Change) {
      const { records, content } = store.getState()
      const changed = new Map<string, BookContent>()
      const change = (bookId: string, native: string, sentenceId: string, key: string, row: ExplainRow | null) => {
        const now = changed.get(bookId) ?? content.get(bookId)
        const chapter = chapterOf(sentenceId)
        if (!now || records.books.get(bookId)?.explainLang !== native || !now.text.some((p) => p.chapter === chapter)) return
        const rest = (now.rows?.[chapter] ?? []).filter((r) => r.key !== key)
        changed.set(bookId, { ...now, rows: { ...now.rows, [chapter]: row ? [...rest, row] : rest } })
      }
      for (const r of put) change(r.bookId, r.native, r.sentenceId, r.key, r)
      for (const key of gone) {
        const [bookId = '', native = ''] = key.split('/')
        change(bookId, native, sentenceIn(key), key, null)
      }
      if (changed.size) this.setContent([...changed])
    },
    /** 读出书架上每本书的内容。读不出来的先跳过，不拖累别的书 */
    async loadContent(files: ContentStore) {
      const { records, content } = store.getState()
      const wanted = [...records.books.values()].filter((b) => !content.has(b.id))
      const loaded = await Promise.all(
        wanted.map(async (b) =>
          files.load(b).then(
            (c) => [b.id, c] as [string, BookContent],
            () => null,
          ),
        ),
      )
      this.setContent(loaded.filter((x) => x !== null))
    },
    /** 把几章的正文读进来。已经有的、还没有做好的不读 */
    async loadChapters(files: ContentStore, bookId: string, chapters: readonly string[]): Promise<void> {
      const book = store.getState().records.books.get(bookId)
      const now = store.getState().content.get(bookId)
      if (!book || !now?.outline) return
      const have = new Set(now.text.map((p) => p.chapter))
      const ready = new Set(now.outline.chapters.filter((c) => c.done).map((c) => c.id))
      const wanted = chapters.filter((c) => ready.has(c) && !have.has(c))
      const fresh = wanted.filter((c) => !reading.has(`${bookId}/${c}`))
      if (fresh.length) {
        const job = files
          .loadChapters(book, fresh)
          .then((got) => {
            const { content } = store.getState()
            const old = content.get(bookId)
            if (old) this.setContent([[bookId, { ...old, text: [...old.text, ...got.text], explain: [...old.explain, ...got.explain], rows: { ...old.rows, ...got.rows } }]])
          })
          .finally(() => {
            for (const c of fresh) reading.delete(`${bookId}/${c}`)
          })
        for (const c of fresh) reading.set(`${bookId}/${c}`, job)
      }
      await Promise.all(wanted.map((c) => reading.get(`${bookId}/${c}`)))
    },
    /** 等所有改动都存好 */
    settled: () => queue,
    onSaveError(listener: (error: unknown) => void) {
      failed.add(listener)
      return () => failed.delete(listener)
    },
  }
}
