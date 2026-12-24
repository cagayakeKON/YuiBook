import { isNativeLang, NATIVE, type NativeCode } from '@yuibook/languages'
import { bytesOf, type CollectionName, clashes, merge, PUSH_COUNT, type Pulled, type Pushed, RECORD_MAX, type RecordChange, type RecordOf, readRecord, recordSchemas, same, sameContent, type Version } from '@yuibook/shared'
import type { Change, Database, Key, Write } from '../db/index.ts'
import { ServerTrouble, withRestart } from './server.ts'
import type { Base, SyncTable } from './table.ts'

export interface Remote {
  /** epoch 是 null 就是第一次 */
  pull(epoch: string | null, after: number): Promise<Pulled>
  push(epoch: string, changes: RecordChange[]): Promise<Pushed>
}
/** 应用认得的格式。加一类记录会自己变；记录的 v 加一时，把前面的数字加一 */
const FORMAT = `1:${Object.keys(recordSchemas).join()}`
/** 一次请求大约这么大。一条就超过的，单独发 */
const PART = 1_000_000
/** 别的设备一直抢先，最多再合并这么多次，下一轮再说 */
const TURNS = 20
/** 改了这几类，要看看放在一起对不对 */
const CLASHING: readonly string[] = ['tags', 'favorites', 'edits']

type AnyRecord = RecordOf[CollectionName]
/**
 * writes 是刚放进本机的。already 是本机的库里已经有的：上一次存好了就被关掉，
 * 现在这个画面可能是在那以前读的，要再看一眼。
 */
export type Ear = (writes: Write[], already: Key[]) => void
const keyOf = (w: { collection: string; id: string }) => `${w.collection}/${w.id}`
const isKnown = (c: RecordChange): c is RecordChange & { collection: CollectionName } => c.collection in recordSchemas
/** 缺的项补上，后面都用补好的来比。比这个应用新的格式，或者坏了的，readable 是 false，原样留着 */
function reading(c: RecordChange & { collection: CollectionName }) {
  const record = c.record && c.record.id === c.id ? readRecord(c.collection, c.record) : null
  return record ? { ...c, record: record as RecordChange['record'], readable: true } : { ...c, readable: !c.record }
}

/**
 * 和服务器对一遍：先拉别的设备改的，合并进本机，再交上本机的。
 * 每一步都先存本机的记录、再记下看到了服务器的哪一份，所以停在哪里都能重来，结果一样。
 */
export function createSync(db: Database, table: SyncTable, remote: Remote, initialNative?: () => NativeCode) {
  /** 可能改过的。每次打开应用，第一次要全部比一遍 */
  const touched = new Map<string, Key>()
  let all = true
  let messy = false
  /** 太大、交不上去的有几条 */
  let held = 0
  let seen = 0
  const ears = new Set<Ear>()
  const off = db.onChange(({ collection, id }) => touched.set(`${collection}/${id}`, { collection, id }))

  /** 服务器给的，放进本机。本机也改过的先合并，合出来的下一步再交上去 */
  async function take(changes: RecordChange[]): Promise<void> {
    const known = changes.filter(isKnown).map(reading)
    if (!known.length) return
    const bases = await table.find(known.map(keyOf))
    const locals = new Map((await db.read(known)).map((w) => [keyOf(w), w]))
    const saves: Change[] = []
    const already: Key[] = []
    const next: Base[] = []
    for (const { readable, ...c } of known) {
      const key = keyOf(c)
      const base = bases.get(key)
      if (base && !base.locked && (c.seq < base.seq || (c.seq === base.seq && same(base.record, c.record)))) continue
      if (!readable) {
        next.push({ ...c, key, locked: true })
        continue
      }
      const local = locals.get(key)
      const restoring = base?.seq === 0 && !base.locked
      const mine: Version<AnyRecord> = { record: local?.record ?? null, at: local?.at ?? (restoring && !base.record ? base.at : 0) }
      const theirs = { record: c.record as AnyRecord | null, at: c.at }
      const was = base && !base.locked ? { record: base.record as AnyRecord | null, at: base.at } : null
      // 从来没有存过的，不算“删掉了”
      const changed = local?.at !== undefined && !(was && same(mine.record, was.record)) && !sameContent(mine.record, theirs.record)
      // 备份比已同步版本更旧时，本机在那之后离线做的改动也有效。
      // 本机完全没有记录（连删除时间也没有）才退回已同步版本。
      const restored = restoring && was && was.at > theirs.at ? (local?.at === undefined ? was : mine) : null
      // 未改过的预置内容可能来自不同系统语言。首次拉取以账号那一份为准。
      const seed = !base && mine.at === 0 && theirs.at === 0 && (c.collection === 'books' || c.collection === 'favorites')
      let now = restored ?? (changed && !seed ? merge(c.collection, was as never, mine as never, theirs as never) : theirs)
      if (!base && key === 'settings/all' && now.record && theirs.record) {
        const choice = (theirs.record as RecordOf['settings']).values.nativeLang
        const record = now.record as RecordOf['settings']
        if (isNativeLang(choice)) now = { ...now, record: { ...record, values: { ...record.values, nativeLang: choice } } }
      }
      if (!same(now.record, mine.record)) saves.push({ collection: c.collection, id: c.id, record: now.record, at: now.at, base: mine.record } as Change)
      else already.push({ collection: c.collection, id: c.id })
      // 合出来和服务器的不一样，要交上去。本机的没有变时不会有通知，所以在这里记
      if (!same(now.record, theirs.record)) touched.set(key, { collection: c.collection, id: c.id })
      next.push({ ...c, key })
    }
    await db.save(saves)
    await table.put(next)
    messy ||= saves.some((s) => CLASHING.includes(s.collection))
    if (saves.length || already.length) for (const f of ears) f(saves, already)
  }

  /** 单独看都没有错、放在一起不对的：两个同名的标签，盖住同一句的两条修改。每台设备算出来的都一样 */
  async function tidy(): Promise<void> {
    messy = false
    const records = await db.load()
    const { drop, favorites } = clashes(records)
    // 时间只加 1：各台设备写的一模一样，用户后来真的改过的也不会被盖掉
    const gone = (collection: 'tags' | 'edits', ids: string[]) => ids.map((id) => ({ collection, id, record: null, at: (records[collection].get(id)?.updatedAt ?? 0) + 1, base: records[collection].get(id) ?? null }) as Change)
    const moved = favorites.map((f) => ({ collection: 'favorites', id: f.id, record: { ...f, updatedAt: f.updatedAt + 1 }, base: records.favorites.get(f.id) ?? null }) as Change)
    await db.save([...gone('tags', drop.tags), ...gone('edits', drop.edits), ...moved])
  }

  async function pull(): Promise<void> {
    for (let more = true; more; ) {
      const { epoch, seq, format } = await table.progress()
      const fresh = format !== FORMAT
      const got = await remote.pull(epoch, fresh ? 0 : seq)
      await take(got.changes)
      seen = fresh ? got.seq : Math.max(seq, got.seq)
      await table.advance({ epoch: got.epoch, seq: seen, format: FORMAT })
      more = got.more
    }
  }

  /** 本机推断的初值只在账号第一次拉取完成后补入。已有数据的旧账号沿用简体中文。 */
  async function ensureNative(initial: () => NativeCode): Promise<void> {
    const key = { collection: 'settings', id: 'all' } as const
    const base = (await table.find([keyOf(key)])).get(keyOf(key))
    if (base?.locked) return
    const [stored] = await db.read([key])
    if (stored?.collection !== 'settings') return
    // 本机记录丢失由 waiting() 从同步表恢复，不用默认值盖掉整条设置或删除标记。
    if (!stored.record && (base || stored.at !== undefined)) return
    const old = stored.record
    if (old?.values.nativeLang !== undefined) return
    const nativeLang = seen === 0 ? initial() : NATIVE
    const record = { id: key.id, v: 1 as const, updatedAt: 0, ...old, values: { ...old?.values, nativeLang } }
    await db.save([{ ...key, base: old, record }])
    for (const f of ears) f([], [key])
  }

  /** 哪几条和服务器上的不一样。keys 是 null 就全部比一遍 */
  async function waiting(keys: Key[] | null): Promise<RecordChange[]> {
    const rows: RecordChange[] = []
    const check = (bases: Map<string, Base>, { collection, id, record, at }: Write) => {
      const base = bases.get(`${collection}/${id}`)
      if (base?.locked || at === undefined || (base?.seq !== 0 && same(base?.record ?? null, record))) return
      rows.push({ collection, id, seq: base?.seq ?? 0, at: Math.max(0, Math.round(at)), record: record as RecordChange['record'] })
    }
    if (keys) {
      const bases = await table.find(keys.map(keyOf))
      for (const w of await db.read(keys)) check(bases, w)
    } else {
      const [bases, records] = await Promise.all([table.all(), db.load()])
      for (const [collection, map] of Object.entries(records) as [CollectionName, ReadonlyMap<string, AnyRecord>][]) for (const [id, record] of map) check(bases, { collection, id, record, at: record.updatedAt } as Write)
      // 服务器上有、本机没有的：删掉了。连删掉的记号都没有，是本机丢了，放回来，不能当成删掉
      const missing = [...bases.values()].filter((b) => (b.record || b.seq === 0) && !b.locked && isKnown(b) && !records[b.collection].has(b.id)) as (Base & Key)[]
      const found = missing.length ? await db.read(missing) : []
      for (const w of found) check(bases, w)
      const lost = found.flatMap((w) => (w.at === undefined ? [bases.get(keyOf(w)) as Base] : []))
      for (const b of lost) if (b.seq === 0) check(bases, b as Write)
      await db.save(lost.map(({ collection, id, record, at }) => ({ collection, id, record, at, base: null }) as Change))
    }
    const small = rows.filter((r) => !r.record || bytesOf(JSON.stringify(r.record)) <= RECORD_MAX)
    if (!keys || rows.length > small.length) held = rows.length - small.length
    return small
  }

  async function push(): Promise<void> {
    const whole = all
    let rows: RecordChange[] = []
    let keys: Map<string, Key> | null = null
    try {
      for (let turn = 0; ; turn++) {
        if (messy) await tidy()
        if (!whole || turn) keys = new Map([...rows.map((r) => [keyOf(r), r as Key] as const), ...touched])
        touched.clear()
        if (keys && !keys.size) break
        rows = await waiting(keys && [...keys.values()])
        if (!rows.length) break
        if (turn === TURNS) throw new ServerTrouble('broken')
        for (const part of partsOf(rows)) await send(part)
      }
      all = false
    } catch (e) {
      // 没有交上去的下次再比。第一遍没有做完，下次还是全部比
      for (const [key, k] of keys ?? []) touched.set(key, k)
      throw e
    }
  }
  async function send(part: RecordChange[]): Promise<void> {
    const { epoch, seq } = await table.progress()
    const got = await remote.push(epoch ?? '', part)
    const mine = new Map(part.map((c) => [keyOf(c), c]))
    await table.put(
      got.saved.flatMap((s) => {
        const c = mine.get(keyOf(s))
        return c ? [{ ...c, key: keyOf(s), seq: s.seq }] : []
      }),
    )
    await take(got.changes)
    // 中间没有别人的修改，就不用把自己刚交的再拉一遍
    if (seq >= got.from) {
      seen = Math.max(seq, got.to)
      await table.advance({ seq: seen })
    }
  }

  return {
    /** 对一遍。pull 是 false 时只交本机的，服务器那边有变化会另外通知 */
    run(withPull = true): Promise<void> {
      return withRestart(
        async (again) => {
          const { epoch, format } = await table.progress()
          if (withPull || again || !epoch || format !== FORMAT || (all && initialNative)) await pull()
          if (all && initialNative) await ensureNative(initialNative)
          await push()
        },
        async () => {
          await table.restart()
          all = true
        },
      )
    },
    /** 还有几条没有交上去 */
    waiting: async (): Promise<number> => (await waiting(all ? null : [...touched.values()])).length,
    held: () => held,
    /** 同步到第几号 */
    seen: () => seen,
    /** 从服务器拿到、放进本机的 */
    onArrive(listener: Ear): () => void {
      ears.add(listener)
      return () => void ears.delete(listener)
    },
    stop: off,
  }
}
export type Sync = ReturnType<typeof createSync>

/** 分成几次请求 */
function partsOf(rows: RecordChange[]): RecordChange[][] {
  const parts: RecordChange[][] = []
  let size = Number.POSITIVE_INFINITY
  for (const r of rows) {
    const mine = bytesOf(JSON.stringify(r))
    if (size + mine > PART || (parts.at(-1)?.length ?? 0) >= PUSH_COUNT) {
      parts.push([])
      size = 0
    }
    parts.at(-1)?.push(r)
    size += mine
  }
  return parts
}
