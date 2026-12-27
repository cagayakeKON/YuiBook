import { atSource, bytesOf, type CollectionName, notAhead, type Pulled, type Pushed, quoteBudget, quoteBudgetKey, type quoteRequest, RECORD_MAX, type RecordChange, type RecordOf, readRecord, sameContent, sourceKey, sourcesOf, withoutFuture } from '@yuibook/shared'
import type { z } from 'zod'
import { Refused } from '../auth/accounts.ts'
import { type Db, epochOf } from '../db/index.ts'

interface Row {
  collection: string
  id: string
  seq: number
  at: number
  restored_seq?: number | null
  body: string | null
}
/** 服务器自己要写的一条。只有外面的 AI 存东西时才有 */
export type Writing = { [K in CollectionName]: { collection: K; record: RecordOf[K] } }[CollectionName]
/** 同步时要原样保留的记录，服务器上的工具不能改写。 */
export class UnknownRecord extends Error {}
export class RecordTooLarge extends Refused {
  readonly rejected: Pick<RecordChange, 'collection' | 'id'>
  constructor(collection: string, id: string) {
    super('badRequest')
    this.rejected = { collection, id }
  }
}
/** 写之前是什么样子，写成了第几号 */
export interface Written {
  collection: string
  id: string
  prior?: number
  before: string | null
  seq: number
}
/** 一次最多给多少条、多少个字符。条数少、有图片时，先到的那个算 */
const PAGE = 200
const PAGE_SIZE = 2_000_000

const changeOf = ({ body, restored_seq: _, ...row }: Row): RecordChange => ({ ...row, record: body === null ? null : (JSON.parse(body) as Record<string, unknown>) })
/** 单条和整批有各自的上限。按最后入库的 UTF-8 字节数检查，超限时回滚这一批。 */
function bodyOf(collection: string, record: { id: string; updatedAt: number }): string {
  const body = JSON.stringify(record)
  if (bytesOf(body) > RECORD_MAX) throw new RecordTooLarge(collection, record.id)
  return body
}

/** 用户的记录。只看编号、时间和大小，不看内容。每个方法都要说是哪个账号，别的账号的碰不到 */
export function recordsIn(db: Db) {
  const last = db.prepare<[string], { seq: number | null }>('SELECT max(seq) AS seq FROM records WHERE account = ?')
  const after = db.prepare<[string, number, number], Row>('SELECT collection, id, seq, at, body FROM records WHERE account = ? AND seq > ? ORDER BY seq LIMIT ?')
  const one = db.prepare<[string, string, string], Row>('SELECT collection, id, seq, at, body,restored_seq FROM records WHERE account = ? AND collection = ? AND id = ?')
  const put = db.prepare('INSERT INTO records (account, collection, id, seq, at, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account, collection, id) DO UPDATE SET seq = excluded.seq, at = excluded.at, body = excluded.body,restored_seq=NULL')

  const lastOf = (account: string): number => last.get(account)?.seq ?? 0
  /** 设备认得的是另一份数据库，或者比我们知道的还多：从备份恢复过，要从头比一遍 */
  const check = (account: string, known: string | undefined, seq: number) => {
    if ((known !== undefined && known !== epochOf(db)) || seq > lastOf(account)) throw new Refused('restart')
  }

  const every = db.prepare<[string, string], { body: string }>('SELECT body FROM records WHERE account = ? AND collection = ? AND body IS NOT NULL')
  const tagIds = db.prepare<[string], { id: string }>(`SELECT DISTINCT tag.value AS id FROM records r, json_each(r.body, '$.tags') tag
    WHERE r.account = ? AND r.collection = 'favorites' AND r.body IS NOT NULL AND tag.type = 'text'`)
  const locked = (collection: CollectionName, row: Row | undefined): boolean => !!row?.body && !readRecord(collection, JSON.parse(row.body))
  /** 比原来的那一份晚，设备合并时才不会当成旧的 */
  const later = (before: Row | undefined, now: number) => Math.max(now, (before?.at ?? 0) + 1)

  return {
    lastOf,
    reserveQuote: db.transaction((account: string, request: z.infer<typeof quoteRequest>, now: number) => {
      const id = quoteBudgetKey(request.bookId)
      const old = one.get(account, 'settings', id)
      const budget = old?.body ? quoteBudget.parse(JSON.parse(old.body).values) : { high: 0, count: 0 }
      if (request.level <= budget.high || budget.count >= request.max) return { ...budget, granted: false }
      const values = { high: request.level, count: budget.count + 1 }
      const updatedAt = later(old, now)
      put.run(account, 'settings', id, lastOf(account) + 1, updatedAt, bodyOf('settings', { id, v: 1, updatedAt, values } as RecordOf['settings']))
      return { ...values, granted: true }
    }).immediate,
    get<K extends CollectionName>(account: string, collection: K, id: string): RecordOf[K] | undefined {
      const row = one.get(account, collection, id)
      if (!row?.body) return
      const parsed = readRecord(collection, JSON.parse(row.body))
      if (parsed?.id !== id) throw new UnknownRecord()
      return parsed
    },
    // 查询只反序列化所需的页。排序字段是固定枚举，账号、语言与日期全部绑定。
    recent<K extends 'words' | 'lookups'>(account: string, kind: K, ask: { language?: string | undefined; since?: string | undefined; limit: number; offset: number; order?: string | undefined }): RecordOf[K][] {
      const time = kind === 'lookups' ? "coalesce(json_extract(body,'$.lookedAt'),json_extract(body,'$.updatedAt'))" : "json_extract(body,'$.updatedAt')"
      const order = ask.order === 'count' ? "json_extract(body,'$.count') DESC," : ''
      const rows = db.prepare<{ account: string; kind: string; lang: string | null; since: number; limit: number; offset: number }, { body: string }>(`
        SELECT body FROM records WHERE account=@account AND collection=@kind AND body IS NOT NULL
        AND coalesce(json_extract(body,'$.v'),1)=1 AND (@lang IS NULL OR json_extract(body,'$.lang')=@lang)
        AND ${time}>=@since ORDER BY ${order}${time} DESC,id LIMIT @limit OFFSET @offset`)
      return rows.all({ account, kind, lang: ask.language ?? null, since: ask.since ? Date.parse(ask.since) : 0, limit: ask.limit + 1, offset: ask.offset }).flatMap(({ body }) => readRecord(kind, JSON.parse(body)) ?? [])
    },
    shelves(account: string, limit: number, offset: number) {
      const rows = db.prepare<[string, number, number], { body: string }>(`
        SELECT b.body FROM records b LEFT JOIN records p ON p.account=b.account AND p.collection='progress' AND p.id=b.id
        WHERE b.account=? AND b.collection='books' AND b.body IS NOT NULL AND json_extract(b.body,'$.removedAt') IS NULL
        ORDER BY coalesce(json_extract(p.body,'$.openedAt'),0) DESC,b.id LIMIT ? OFFSET ?`)
      return rows.all(account, limit, offset).flatMap(({ body }) => readRecord('books', JSON.parse(body)) ?? [])
    },
    edits(account: string, book: string) {
      const rows = db.prepare<[string, string], { body: string }>("SELECT body FROM records WHERE account=? AND collection='edits' AND body IS NOT NULL AND json_extract(body,'$.bookId')=?")
      return rows.all(account, book).map(({ body }) => {
        const edit = readRecord('edits', JSON.parse(body))
        if (!edit) throw new UnknownRecord()
        return edit
      })
    },
    favorites(account: string, ask: { kind?: string | undefined; language?: string | undefined; book?: string | undefined; since?: string | undefined; query?: string | undefined; offset: number; limit: number }, tagIds: string[] | null) {
      type Params = { account: string; kind: string | null; lang: string | null; book: string | null; since: number; tags: string | null }
      const params = { account, kind: ask.kind ?? null, lang: ask.language ?? null, book: ask.book ?? null, since: ask.since ? Date.parse(ask.since) : 0, tags: tagIds && JSON.stringify(tagIds) }
      const where = `FROM records WHERE account=@account AND collection='favorites' AND body IS NOT NULL
        AND coalesce(json_extract(body,'$.v'),1)=1 AND NOT coalesce(json_extract(body,'$.sample'),0)
        AND json_extract(body,'$.createdAt')>=@since
        AND (@kind IS NULL OR json_extract(body,'$.kind')=@kind)
        AND (@lang IS NULL OR json_extract(body,'$.lang')=@lang)
        AND (@book IS NULL OR json_extract(body,'$.source.bookId')=@book OR EXISTS(SELECT 1 FROM json_each(body,'$.otherSources') WHERE json_extract(value,'$.source.bookId')=@book))
        AND (@tags IS NULL OR EXISTS(SELECT 1 FROM json_each(body,'$.tags') WHERE value IN(SELECT value FROM json_each(@tags))))`
      const select = `SELECT body ${where} ORDER BY json_extract(body,'$.createdAt') DESC,id`
      const selected = (f: RecordOf['favorites']) => {
        const c = ask.book && f.otherSources?.find((s) => s.source.from === 'book' && s.source.bookId === ask.book)
        return c ? atSource(f, sourceKey(c)) : f
      }
      if (!ask.query) {
        const total = db.prepare<Params, { n: number }>(`SELECT count(*) n ${where}`).get(params)?.n ?? 0
        const rows = db.prepare<Params & { limit: number; offset: number }, { body: string }>(`${select} LIMIT @limit OFFSET @offset`)
        const items = rows.all({ ...params, limit: ask.limit, offset: ask.offset }).flatMap(({ body }) => readRecord('favorites', JSON.parse(body)) ?? [])
        return { items: items.map(selected), total }
      }
      // 子串采用与客户端相同的大小写规则，不把长释义和笔记全部留在内存中。
      const items: RecordOf['favorites'][] = []
      const q = ask.query.toLowerCase()
      let total = 0
      for (const { body } of db.prepare<Params, { body: string }>(select).iterate(params)) {
        const f = readRecord('favorites', JSON.parse(body))
        if (!f) continue
        if (
          !sourcesOf(f).some((c) => (!ask.book || (c.source.from === 'book' && c.source.bookId === ask.book)) && [f.text, c.own.reading ?? f.reading, c.own.meaning ?? c.meaning, c.detail, c.sentence?.text, c.sentence?.translation].some((v) => v?.toLowerCase().includes(q))) &&
          !this.get(account, 'notes', f.id)?.text.toLowerCase().includes(q)
        )
          continue
        if (total++ >= ask.offset && items.length < ask.limit) items.push(selected(f))
      }
      return { items, total }
    },
    matching(account: string, texts: string[]) {
      const found: RecordOf['favorites'][] = []
      const rows = db.prepare<[string, string], { body: string }>(`SELECT body FROM records WHERE account=? AND collection='favorites' AND body IS NOT NULL AND json_extract(body,'$.text') IN (SELECT value FROM json_each(?))`)
      for (const { body } of rows.iterate(account, JSON.stringify(texts))) {
        const item = readRecord('favorites', JSON.parse(body))
        if (item) found.push(item)
      }
      return found
    },
    /** 只允许用同一账号、同一版本的收藏标题生成变更摘要。 */
    favoriteSummary(account: string, written: Written): string | null {
      const row = one.get(account, 'favorites', written.id)
      if (!row?.body || (row.restored_seq ?? row.seq) !== written.seq || written.collection !== 'favorites') return null
      const favorite = readRecord('favorites', JSON.parse(row.body))
      if (!favorite || favorite.id !== written.id) return null
      const text = [...favorite.text.replace(/[\p{C}\s]+/gu, ' ').trim()]
      return text.length ? text.slice(0, 36).join('') + (text.length > 36 ? '…' : '') : null
    },
    /** 一类的全部记录。看不懂的（更新的应用存的）跳过 */
    all<K extends CollectionName>(account: string, collection: K): Map<string, RecordOf[K]> {
      const found = new Map<string, RecordOf[K]>()
      for (const { body } of every.iterate(account, collection)) {
        const record = readRecord(collection, JSON.parse(body))
        if (record) found.set(record.id, record)
      }
      return found
    },
    /** 一次存好几条时先挑出不能写的，其余的照常存。 */
    locked: (account: string, collection: CollectionName, id: string): boolean => locked(collection, one.get(account, collection, id)),
    /** 直接写进去，设备收到通知再来拉。要在事务里用 */
    write(account: string, writes: readonly Writing[], now: number): Written[] {
      return writes.map(({ collection, record }) => {
        const before = one.get(account, collection, record.id)
        // all() 跳过了看不懂的记录，不代表这个位置是空的。
        if (locked(collection, before)) throw new UnknownRecord()
        const at = later(before, now)
        const seq = lastOf(account) + 1
        put.run(account, collection, record.id, seq, at, bodyOf(collection, { ...record, updatedAt: at }))
        return { collection, id: record.id, prior: before?.restored_seq ?? before?.seq ?? 0, before: before?.body ?? null, seq }
      })
    },
    /** 放回写之前的样子。后来又改过的不动，返回有几条 */
    putBack(account: string, written: readonly Written[], now: number): number {
      const kept = new Set<string>()
      // 笔记与收藏是一项。任一部分被后来改过，就整项保留。
      for (const w of written) {
        const row = one.get(account, w.collection, w.id)
        if (w.collection !== 'tags' && (row?.restored_seq ?? row?.seq) !== w.seq) kept.add(w.id)
      }
      let used: Set<string> | undefined
      // 先还原收藏，再查仍被引用的标签，也包括后来改过的收藏和其他批次。
      const isTag = (w: Written) => w.collection === 'tags'
      for (const { collection, id, before, seq, prior } of [...written.filter((w) => !isTag(w)), ...written.filter(isTag)]) {
        const current = one.get(account, collection, id)
        if (collection === 'tags' && !before) used ??= new Set(tagIds.all(account).map((row) => row.id))
        if (kept.has(id) || (current?.restored_seq ?? current?.seq) !== seq || (collection === 'tags' && !before && used?.has(id))) {
          continue
        }
        const at = later(current, now)
        put.run(account, collection, id, lastOf(account) + 1, at, before && bodyOf(collection, { ...JSON.parse(before), updatedAt: at }))
        if (prior) db.prepare('UPDATE records SET restored_seq=? WHERE account=? AND collection=? AND id=?').run(prior, account, collection, id)
      }
      return kept.size
    },
    pull(account: string, from: number, known?: string): Pulled {
      check(account, known, from)
      const changes: RecordChange[] = []
      let size = 0
      let more = false
      for (const row of after.iterate(account, from, PAGE + 1)) {
        size += Buffer.byteLength(JSON.stringify(changeOf(row))) + 1
        if (changes.length === PAGE || (changes.length && size > PAGE_SIZE)) {
          more = true
          break
        }
        changes.push(changeOf(row))
      }
      return { epoch: epochOf(db), changes, seq: changes.at(-1)?.seq ?? from, more }
    },
    /** 一次交的全部一起存。只有看过最新那一份的才收，不然把最新的给回去，由设备合并 */
    push: db.transaction((account: string, known: string, changes: RecordChange[], now: number): Pushed => {
      check(account, known, 0)
      const from = lastOf(account)
      let to = from
      const saved: Pushed['saved'] = []
      const back: RecordChange[] = []
      let bytes = 0
      for (const c of changes) {
        const { collection, id } = c
        const found = one.get(account, collection, id)
        if (collection === 'settings' && id.startsWith(quoteBudgetKey(''))) {
          if (!found || !sameContent(changeOf(found).record, c.record)) throw new Refused('badRequest')
          saved.push({ collection, id, seq: found.seq })
          continue
        }
        const there = found && changeOf(found)
        if ((there?.seq ?? 0) !== c.seq) {
          // 上一次其实收到了，只是回答没有送到，又交了一遍
          if (there && sameContent(there.record, c.record)) saved.push({ collection, id, seq: there.seq })
          // 设备见过，我们却没有：丢过数据，要从头比
          else if (!there) throw new Refused('restart')
          else {
            bytes += Buffer.byteLength(JSON.stringify(there)) + 1
            if (back.length && bytes > PAGE_SIZE) break
            back.push(there)
          }
          continue
        }
        const at = notAhead(c.at, now)
        const record = c.record && withoutFuture({ ...c.record, id, updatedAt: at }, now)
        put.run(account, collection, id, ++to, at, record && bodyOf(collection, record))
        saved.push({ collection, id, seq: to })
        if (at !== c.at || !sameContent(record, c.record)) back.push({ collection, id, seq: to, at, record })
      }
      return { epoch: epochOf(db), saved, changes: back, from, to }
    }).immediate as (account: string, known: string, changes: RecordChange[], now: number) => Pushed,
  }
}
export type Records = ReturnType<typeof recordsIn>
