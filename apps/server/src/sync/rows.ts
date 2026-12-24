import { type CloudRow, type RowsPulled, type RowsPushed, type ShelvesChanged, same } from '@yuibook/shared'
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
  const changed = db.prepare<[string, number], { shelf: string }>('SELECT DISTINCT shelf FROM rows WHERE account = ? AND seq > ?')
  const all = db.prepare<[string, string], { key: string }>('SELECT key FROM rows WHERE account = ? AND shelf = ? AND body IS NOT NULL')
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
        size += row.body?.length ?? 0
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
      if (clear) for (const { key } of all.all(account, shelf)) put.run(account, shelf, key, ++to, null)
      const saved: RowsPushed['saved'] = []
      const back: CloudRow[] = []
      for (const { key, seq, body } of rows) {
        const found = one.get(account, shelf, key)
        const there = found && rowOf(found)
        // 刚在这一次里清掉的，不算别人改的
        if (there && there.seq !== seq && !(clear && there.seq > from)) {
          if (same(there.body, body)) saved.push({ key, seq: there.seq })
          else back.push(there)
          continue
        }
        if (!there && seq > 0) throw new Refused('restart')
        // 本来就没有的，不用留一个“删掉了”
        if (!there && body === null) {
          saved.push({ key, seq: 0 })
          continue
        }
        put.run(account, shelf, key, ++to, body && JSON.stringify(body))
        saved.push({ key, seq: to })
      }
      return { epoch: epochOf(db), saved, rows: back, last: before, from, to }
    }).immediate as (account: string, known: string, shelf: string, clear: boolean, rows: CloudRow[]) => RowsPushed,
  }
}
export type Rows = ReturnType<typeof rowsIn>
