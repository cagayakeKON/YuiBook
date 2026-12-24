import { bytesOf, type CollectionName, notAhead, type Pulled, type Pushed, RECORD_MAX, type RecordChange, type RecordOf, readRecord, sameContent, withoutFuture } from '@yuibook/shared'
import { Refused } from '../auth/accounts.ts'
import { type Db, epochOf } from '../db/index.ts'

interface Row {
  collection: string
  id: string
  seq: number
  at: number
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
  before: string | null
  seq: number
}
/** 一次最多给多少条、多少个字符。条数少、有图片时，先到的那个算 */
const PAGE = 200
const PAGE_SIZE = 2_000_000

const changeOf = ({ body, ...row }: Row): RecordChange => ({ ...row, record: body === null ? null : (JSON.parse(body) as Record<string, unknown>) })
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
  const one = db.prepare<[string, string, string], Row>('SELECT collection, id, seq, at, body FROM records WHERE account = ? AND collection = ? AND id = ?')
  const put = db.prepare('INSERT INTO records (account, collection, id, seq, at, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account, collection, id) DO UPDATE SET seq = excluded.seq, at = excluded.at, body = excluded.body')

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
    /** 只允许用同一账号、同一版本的收藏标题生成变更摘要。 */
    favoriteSummary(account: string, written: Written): string | null {
      const row = one.get(account, 'favorites', written.id)
      if (!row?.body || row.seq !== written.seq || written.collection !== 'favorites') return null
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
        return { collection, id: record.id, before: before?.body ?? null, seq }
      })
    },
    /** 放回写之前的样子。后来又改过的不动，返回有几条 */
    putBack(account: string, written: readonly Written[], now: number): number {
      let kept = 0
      let used: Set<string> | undefined
      // 先还原收藏，再查仍被引用的标签，也包括后来改过的收藏和其他批次。
      const isTag = (w: Written) => w.collection === 'tags'
      for (const { collection, id, before, seq } of [...written.filter((w) => !isTag(w)), ...written.filter(isTag)]) {
        const current = one.get(account, collection, id)
        if (collection === 'tags' && !before) used ??= new Set(tagIds.all(account).map((row) => row.id))
        if (current?.seq !== seq || (collection === 'tags' && !before && used?.has(id))) {
          kept++
          continue
        }
        const at = later(current, now)
        put.run(account, collection, id, lastOf(account) + 1, at, before && bodyOf(collection, { ...JSON.parse(before), updatedAt: at }))
      }
      return kept
    },
    pull(account: string, from: number, known?: string): Pulled {
      check(account, known, from)
      const changes: RecordChange[] = []
      let size = 0
      let more = false
      for (const row of after.iterate(account, from, PAGE + 1)) {
        size += row.body?.length ?? 0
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
      for (const c of changes) {
        const { collection, id } = c
        const found = one.get(account, collection, id)
        const there = found && changeOf(found)
        if ((there?.seq ?? 0) !== c.seq) {
          // 上一次其实收到了，只是回答没有送到，又交了一遍
          if (there && sameContent(there.record, c.record)) saved.push({ collection, id, seq: there.seq })
          // 设备见过，我们却没有：丢过数据，要从头比
          else if (!there) throw new Refused('restart')
          else back.push(there)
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
