import { type CloudRow, matchesExplanation, type RowsPulled, type RowsPushed, type ShelvesChanged, same } from '@yuibook/shared'
import { Refused } from '../auth/accounts.ts'
import { type Db, epochOf } from '../db/index.ts'

interface Row {
  key: string
  seq: number
  body: string | null
}
/** 一次最多给多少行、多少个字符 */
const PAGE = 1000
const PAGE_SIZE = 2_000_000
const rowOf = ({ body, ...r }: Row): CloudRow => ({ ...r, body: body === null ? null : JSON.parse(body) })

/** 解释、问答、朗读的说明、用量。和记录一样只看编号、不看内容；不同的是分成一格一格，用到才拉 */
export function rowsIn(db: Db) {
  const top = db.prepare<[string], { seq: number | null }>('SELECT max(seq) AS seq FROM rows WHERE account = ?')
  const last = db.prepare<[string, string], { seq: number | null }>('SELECT max(seq) AS seq FROM rows WHERE account = ? AND shelf = ?')
  const after = db.prepare<[string, string, number, number], Row>('SELECT key, seq, body FROM rows WHERE account = ? AND shelf = ? AND seq > ? ORDER BY seq LIMIT ?')
  const one = db.prepare<[string, string, string], Row>('SELECT key, seq, body FROM rows WHERE account = ? AND shelf = ? AND key = ?')
  const published = db.prepare('SELECT 1 FROM files WHERE account=? AND path=? AND parts IS NOT NULL')
  const changed = db.prepare<[string, number], { shelf: string }>('SELECT DISTINCT shelf FROM rows WHERE account = ? AND seq > ?')
  const put = db.prepare('INSERT INTO rows (account, shelf, key, seq, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT (account, shelf, key) DO UPDATE SET seq = excluded.seq, body = excluded.body')

  const topOf = (account: string): number => top.get(account)?.seq ?? 0
  const lastOf = (account: string, shelf: string): number => last.get(account, shelf)?.seq ?? 0
  const check = (account: string, known: string | undefined, seq: number) => {
    if ((known !== undefined && known !== epochOf(db)) || seq > topOf(account)) throw new Refused('restart')
  }
  return {
    topOf,
    changed(account: string, from: number, known?: string): ShelvesChanged {
      check(account, known, from)
      return { epoch: epochOf(db), shelves: changed.all(account, from).map((r) => r.shelf), seq: topOf(account) }
    },
    pull(account: string, shelf: string, from: number, known?: string): RowsPulled {
      check(account, known, from)
      const rows: CloudRow[] = []
      let size = 0
      let more = false
      for (const row of after.iterate(account, shelf, from, PAGE + 1)) {
        size += Buffer.byteLength(JSON.stringify(rowOf(row))) + 1
        if (rows.length === PAGE || (rows.length && size > PAGE_SIZE)) {
          more = true
          break
        }
        rows.push(rowOf(row))
      }
      return { epoch: epochOf(db), rows, seq: rows.at(-1)?.seq ?? from, more }
    },
    /** 看过最新那一份的才收，不然把最新的给回去，由设备合并 */
    push: db.transaction((account: string, known: string, shelf: string, clear: boolean, rows: CloudRow[]): RowsPushed => {
      check(account, known, 0)
      const from = topOf(account)
      const before = lastOf(account, shelf)
      let to = from
      const book = /^(?:explains|sounds)\/(.+)$/.exec(shelf)?.[1]
      if (book && rows.some((r) => r.body) && db.prepare('SELECT 1 FROM erased_books WHERE account=? AND book=?').get(account, book)) throw new Refused('notFound')
      if (clear) throw new Refused('badRequest')
      if (shelf.startsWith('explains/') && rows.some((row) => !matchesExplanation(shelf, row))) throw new Refused('badRequest')
      const deferred: string[] = []
      const saved: RowsPushed['saved'] = []
      const back: CloudRow[] = []
      let bytes = 0
      for (const { key, seq, body } of rows) {
        const found = one.get(account, shelf, key)
        const there = found && rowOf(found)
        if (there && there.seq !== seq) {
          if (same(there.body, body)) saved.push({ key, seq: there.seq })
          else {
            bytes += Buffer.byteLength(JSON.stringify(there)) + 1
            if (back.length && bytes > PAGE_SIZE) break
            back.push(there)
          }
          continue
        }
        if (!there && seq > 0) throw new Refused('restart')
        if ((shelf === 'words' || shelf.startsWith('sounds/')) && typeof body?.file === 'string' && body.file && !published.get(account, body.file)) {
          deferred.push(key)
          continue
        }
        // 恢复空库时也保留删除凭据，避免后到的离线设备重新上传。
        put.run(account, shelf, key, ++to, body && JSON.stringify(body))
        saved.push({ key, seq: to })
      }
      return { epoch: epochOf(db), saved, ...(deferred.length && { deferred }), rows: back, last: before, from, to }
    }).immediate as (account: string, known: string, shelf: string, clear: boolean, rows: CloudRow[]) => RowsPushed,
  }
}
export type Rows = ReturnType<typeof rowsIn>
