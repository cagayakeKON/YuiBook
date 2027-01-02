import { type BookRecord, type CollectionName, chapterOf, type RecordOf, same } from '@yuibook/shared'
import { createStore } from 'zustand/vanilla'
import { background, handleFailure } from '../errors.ts'
import type { BookContent, ContentStore } from './content/index.ts'
import { type Database, emptyRecords, type Key, type Records, type Write } from './db/index.ts'
import type { Change } from './explains/index.ts'
import { type ExplainRow, sentenceIn } from './explains/row.ts'
import { createLibraryBuilder, indexLibrary, type Library } from './library.ts'
import { readLater } from './notices.ts'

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
  let recut = false
  let db: Database | null = null
  let queue: Promise<void> = Promise.resolve()
  /** 正在存盘的记录。存完之前，数据库传回来的可能是旧值，先记着，存完再去看 */
  const pending = new Map<string, number>()
  const missed = new Map<string, Key>()
  /** 没有存进去的：库里还是哪个样子。下次再存时和它比，不然这次改的会当成别处改的 */
  const unsaved = new Map<string, RecordOf[CollectionName] | null>()
  const retry = new Map<string, Write>()
  const failed = new Set<(error: unknown) => void>()
  /** 正在读的章，同一章不读两次 */
  const reading = new Map<string, Promise<void>>()
  let source: ContentStore | undefined
  /** 任务本身也是这次读取的标识。连着切两次回到同一种语言，第一次的读取也不能覆盖最后一次。 */
  const reloading = new Map<string, { done: Promise<void>; changed: Map<string, ExplainRow | null> }>()

  const recency = new Map<string, number>()
  const pins = new Set<{ book: string; chapter: string }>()
  let serial = 0
  /** 按章重新加载的正文和解释可以淘汰，样书及本次显式请求要保留。 */
  function shrink(content: Map<string, BookContent>, bookId: string, requested: readonly string[]) {
    const keep = new Set(requested.map((c) => `${bookId}/${c}`))
    for (const pin of pins) keep.add(`${pin.book}/${pin.chapter}`)
    const rows = [...content].flatMap(([id, c]) => (c.outline ? c.text.map((p) => ({ id, chapter: p.chapter, key: `${id}/${p.chapter}` })) : []))
    if (rows.length <= 12) return
    const counts = new Map<string, number>()
    const evict = new Map<string, Set<string>>()
    rows.sort((a, b) => (recency.get(b.key) ?? 0) - (recency.get(a.key) ?? 0))
    let total = 0
    for (const { id, chapter, key } of rows) {
      const count = counts.get(id) ?? 0
      if (keep.has(key) || reading.has(key) || (total < 36 && count < 12)) {
        counts.set(id, count + 1)
        total++
        continue
      }
      const gone = evict.get(id) ?? new Set<string>()
      gone.add(chapter)
      evict.set(id, gone)
      recency.delete(key)
    }
    for (const [id, gone] of evict) {
      const old = content.get(id)
      if (!old) continue
      const keepPack = (p: { chapter: string }) => !gone.has(p.chapter)
      content.set(id, { ...old, text: old.text.filter(keepPack), explain: old.explain.filter(keepPack), rows: Object.fromEntries(Object.entries(old.rows ?? {}).filter(([c]) => !gone.has(c))) })
    }
  }
  const keyOf = (w: Key) => `${w.collection}/${w.id}`
  const recordOf = (w: Key) => (store.getState().records[w.collection] as ReadonlyMap<string, RecordOf[CollectionName]>).get(w.id) ?? null
  /** 别处改的，放到画面上。和现在一样的不用重画 */
  const take = (writes: Write[]) => apply(writes.filter((w) => !pending.has(keyOf(w)) && !unsaved.has(keyOf(w)) && !same(recordOf(w), w.record)))
  const refresh = async (from: Database, keys: Key[]) => {
    if (keys.length) take(await from.read(keys))
  }
  function setContent(entries: [string, BookContent][], active?: { bookId: string; chapters: readonly string[] }) {
    const { records, content: old } = store.getState()
    const content = new Map(old)
    for (const [id, value] of entries) content.set(id, currentLanguage(records.books.get(id), value))
    if (active) shrink(content, active.bookId, active.chapters)
    store.setState({ content, library: build(records, content, recut) })
  }
  function reload(book: BookRecord, original: BookContent): BookContent {
    const { id, explainLang } = book
    const files = source
    const chapters = new Set(original.text.map((c) => c.chapter))
    reloading.delete(id)
    const { explanationState: _, ...rest } = original
    if (!chapters.size) return rest
    if (!files) return { ...rest, explanationState: 'failed' }
    const changed = new Map<string, ExplainRow | null>()
    const latest = () => (reloading.get(id)?.changed === changed && store.getState().records.books.get(id)?.explainLang === explainLang ? store.getState().content.get(id) : undefined)
    const done = Promise.resolve()
      .then(async () => {
        if (!latest()) return
        try {
          const got = await files.loadExplanations(book, [...chapters])
          const current = latest()
          if (!current) return
          const keep = new Set(current.text.filter((c) => chapters.has(c.chapter)).map((c) => c.chapter))
          const rows = { ...current.rows }
          for (const c of keep) rows[c] = got.rows[c] ?? []
          // 读取期间刚写好、撤销或同步到达的解释，以新消息为准。
          for (const [key, row] of changed) {
            const c = chapterOf(sentenceIn(key))
            if (!keep.has(c)) continue
            const left = (rows[c] ?? []).filter((r) => r.key !== key)
            rows[c] = row ? [...left, row] : left
          }
          const explain = [...current.explain.filter((p) => !keep.has(p.chapter)), ...got.explain.filter((p) => keep.has(p.chapter))]
          const { explanationState, ...content } = current
          setContent([[id, { ...content, rows, explain, ...((explanationState === 'failed' || got.explanationState === 'failed') && { explanationState: 'failed' as const }) }]])
        } catch (error) {
          const current = latest()
          if (!current) return
          handleFailure(error, readLater)
          setContent([[id, { ...current, explanationState: 'failed' }]])
        }
      })
      .finally(() => {
        if (reloading.get(id)?.changed === changed) reloading.delete(id)
      })
    reloading.set(id, { done, changed })
    return { ...rest, explanationState: 'loading' }
  }
  /** 本机修改、撤销、其他设备的写入都走这里。更新书的同一帧先取下旧解释，正文和录音不动。 */
  function currentLanguage(book: BookRecord | undefined, content: BookContent): BookContent {
    if (!book || book.explainLang === (content.explainLang ?? 'zh-Hans')) return content
    return reload(book, { ...content, explainLang: book.explainLang, explain: [], rows: {} })
  }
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
    let changed: Map<string, BookContent> | undefined
    for (const id of new Set(writes.filter((w) => w.collection === 'books').map((w) => w.id))) {
      const old = content.get(id)
      if (!old) continue
      const current = currentLanguage(updated.books.get(id), old)
      if (current !== old) {
        changed ??= new Map(content)
        changed.set(id, current)
      }
    }
    store.setState({ records: updated, content: changed ?? content, library: build(updated, changed ?? content, recut) })
  }

  return {
    ...store,
    async open(database: Database) {
      db = database
      // 先听再读：读的时候别的标签页存的，读完再看一遍
      let late: Key[] | null = []
      database.onChange((w) => {
        if (late) return void late.push(w)
        const now = recordOf(w)
        if (same(now, w.record)) return
        if (pending.has(keyOf(w))) missed.set(keyOf(w), w)
        // 比手里的还旧，是来晚了的消息。以库里的为准
        else if (now && (w.record?.updatedAt ?? w.at ?? 0) < now.updatedAt) void background(refresh(database, [w]), readLater)
        else take([w])
      })
      const records = await database.load()
      store.setState({ records, library: build(records, store.getState().content, recut) })
      const again = late
      late = null
      await refresh(database, again)
    },
    /** 库里可能有、画面上还没有的，再去看一眼 */
    look: async (keys: Key[]): Promise<void> => (db ? refresh(db, keys) : undefined),
    write(writes: Write[]) {
      const changes = writes.map((w) => ({ ...w, base: recordOf(w) }))
      apply(writes)
      if (!db || !writes.length) return
      for (const w of writes) pending.set(keyOf(w), (pending.get(keyOf(w)) ?? 0) + 1)
      const target = db
      queue = queue
        .then(() => target.save(changes.map((c) => ({ ...c, base: unsaved.has(keyOf(c)) ? (unsaved.get(keyOf(c)) ?? null) : c.base }))))
        .then(
          () => {
            for (const w of writes) {
              unsaved.delete(keyOf(w))
              retry.delete(keyOf(w))
            }
          },
          (error) => {
            for (const w of writes) retry.set(keyOf(w), w)
            for (const c of changes) if (!unsaved.has(keyOf(c))) unsaved.set(keyOf(c), c.base)
            for (const f of failed) f(error)
          },
        )
        .then(() => {
          const late: Key[] = []
          for (const w of writes) {
            const key = keyOf(w)
            const n = (pending.get(key) ?? 1) - 1
            if (n) {
              pending.set(key, n)
              continue
            }
            pending.delete(key)
            const seen = missed.get(key)
            missed.delete(key)
            if (seen) late.push(seen)
          }
          return background(refresh(target, late), readLater)
        })
    },
    pin(book: string, chapter: string) {
      const pin = { book, chapter }
      pins.add(pin)
      return () => void pins.delete(pin)
    },
    setContent,
    /** 用不用 AI 重新切的词。存着的不动，只换显示的词 */
    setRecut(on: boolean) {
      if (on === recut) return
      recut = on
      const { records, content } = store.getState()
      store.setState({ library: build(records, content, recut) })
    },
    /** 已在读取时等同一份，读取失败时只重试本机，不发起 AI 查询。 */
    async retryExplanations(bookId: string): Promise<void> {
      const { records, content } = store.getState()
      const book = records.books.get(bookId)
      const now = content.get(bookId)
      if (book && now?.explanationState === 'failed' && !reloading.has(bookId)) setContent([[bookId, reload(book, now)]])
      await reloading.get(bookId)?.done
    },
    /** 有几句刚解释好，或者换回了原来的。没有读进来的章不用管，读的时候会一起读出来 */
    applyExplains({ put, gone }: Change) {
      const { records, content } = store.getState()
      const changed = new Map<string, BookContent>()
      const change = (bookId: string, native: string, sentenceId: string, key: string, row: ExplainRow | null) => {
        const now = changed.get(bookId) ?? content.get(bookId)
        const chapter = chapterOf(sentenceId)
        if (!now || records.books.get(bookId)?.explainLang !== native || !now.text.some((p) => p.chapter === chapter)) return
        reloading.get(bookId)?.changed.set(key, row)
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
      source = files
      const { records, content } = store.getState()
      const wanted = [...records.books.values()].filter((b) => !content.has(b.id))
      const loaded = await Promise.allSettled(wanted.map(async (b): Promise<[string, BookContent]> => [b.id, await files.load(b)]))
      const found: [string, BookContent][] = []
      for (const item of loaded) {
        if (item.status === 'fulfilled') found.push(item.value)
        // 书架记录可能先于目录到达，目录到时会重新加载。
        else if (!(item.reason instanceof Error && item.reason.message === 'content.missing')) handleFailure(item.reason, readLater)
      }
      this.setContent(found.filter(([id]) => !store.getState().content.has(id)))
      await Promise.all(found.map(([id]) => reloading.get(id)?.done))
    },
    /** 把几章的正文读进来。已经有的、还没有做好的不读 */
    async loadChapters(files: ContentStore, bookId: string, chapters: readonly string[]): Promise<void> {
      source = files
      const book = store.getState().records.books.get(bookId)
      const now = store.getState().content.get(bookId)
      if (!book || !now?.outline) return
      for (const id of chapters) recency.set(`${bookId}/${id}`, ++serial)
      const have = new Set(now.text.map((p) => p.chapter))
      const ready = new Set(now.outline.chapters.filter((c) => c.done).map((c) => c.id))
      const wanted = chapters.filter((c) => ready.has(c) && !have.has(c))
      const fresh = wanted.filter((c) => !reading.has(`${bookId}/${c}`))
      if (fresh.length) {
        const job = files
          .loadChapters(book, fresh)
          .then((got) => {
            const { content, records } = store.getState()
            const old = content.get(bookId)
            const current = records.books.get(bookId)
            if (!old || !current) return
            const text = [...old.text, ...got.text]
            // 请求发出以后切过语言，刚读出的正文仍然可用，解释要重新取。
            const value = current.explainLang !== got.explainLang ? reload(current, { ...old, text }) : { ...old, text, explainLang: got.explainLang, explain: [...old.explain, ...got.explain], rows: { ...old.rows, ...got.rows }, ...(got.explanationState && { explanationState: got.explanationState }) }
            this.setContent([[bookId, value]], { bookId, chapters })
          })
          .finally(() => {
            for (const c of fresh) reading.delete(`${bookId}/${c}`)
          })
        for (const c of fresh) reading.set(`${bookId}/${c}`, job)
      }
      await Promise.all(wanted.map((c) => reading.get(`${bookId}/${c}`)))
      await reloading.get(bookId)?.done
    },
    /** 切换账号、删除关联文件等操作必须先确认写入成功。 */
    async confirmed() {
      while (true) {
        const q = queue
        await q
        if (q === queue) break
      }
      if (unsaved.size) {
        const error = new Error('storage.unsaved')
        for (const f of failed) f(error)
        throw error
      }
    },
    async retrySave() {
      await queue
      const writes = [...retry.values()].filter((w) => !pending.has(keyOf(w)))
      if (writes.length) this.write(writes)
      await this.confirmed()
    },
    /** 等待队列空闲，失败项保留到下次重试。 */
    settled: () => queue,
    onSaveError(listener: (error: unknown) => void) {
      failed.add(listener)
      if (unsaved.size) listener(new Error('storage.unsaved'))
      return () => failed.delete(listener)
    },
  }
}
