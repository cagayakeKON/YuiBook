import { randomUUID } from 'node:crypto'
import type { AppChange } from '@yuibook/shared'
import type { Caller } from '../apps/apps.ts'
import { Refused } from '../auth/accounts.ts'
import type { Db } from '../db/index.ts'
import type { Bell } from '../sync/bell.ts'
import type { Records, Writing, Written } from '../sync/records.ts'
import { NotReadable } from './reading.ts'

const HOUR = 3600 * 1000
/** 这么久以前的不能再撤销，也不再列出来 */
const KEEP = 90 * 24 * HOUR
const SHOWN = 20

/** 要写什么。count 是改了几条，里面不算新建的标签 */
export interface Plan {
  kind: AppChange['kind']
  writes: Writing[]
  count: number
}

/** 外面的 AI 改的每一次都记下来，能一起撤销 */
export function changesIn(db: Db, records: Records, bell: Bell) {
  const insert = db.prepare('INSERT INTO app_changes (id, account, app, name, kind, count, at, before) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')

  const save = db.transaction((who: Caller, now: number, plan: (now: number) => Plan | null): boolean => {
    if (who.stillAllowed && !who.stillAllowed()) throw new NotReadable('Authorization changed. Nothing was saved.')
    const { kind, writes, count } = plan(now) ?? { kind: 'add', writes: [], count: 0 }
    if (!writes.length) return false
    db.prepare('DELETE FROM app_changes WHERE account = ? AND at <= ?').run(who.account, now - KEEP)
    insert.run(randomUUID(), who.account, who.app, who.name, kind, count, now, JSON.stringify(records.write(who.account, writes, now)))
    return true
  }).immediate
  const back = db.transaction((account: string, id: string, now: number): number => {
    const row = db.prepare<[string, string, number], { before: string }>('SELECT before FROM app_changes WHERE id = ? AND account = ? AND undone = 0 AND at>?').get(id, account, now - KEEP)
    if (!row) throw new Refused('notFound')
    db.prepare("UPDATE app_changes SET undone = 1, before = '[]' WHERE id = ?").run(id)
    return records.putBack(account, JSON.parse(row.before) as Written[], now)
  }).immediate

  return {
    sweep(now = Date.now()) {
      db.prepare('DELETE FROM app_changes WHERE at<=?').run(now - KEEP)
    },
    /** plan 在同一次事务里读和算，中间不会有别的设备插进来 */
    save(who: Caller, plan: (now: number) => Plan | null, now = Date.now()): void {
      if (save(who, now, plan)) bell.ring(who.account)
    },
    /** 撤销一次。返回有几条后来又改过，没有动 */
    undo(account: string, id: string, now = Date.now()): number {
      const kept = back(account, id, now)
      bell.ring(account)
      return kept
    },
    recent(account: string, now = Date.now(), beforeId?: string, only?: string, limit = SHOWN): AppChange[] {
      const recent = db
        .prepare<{ account: string; after: number; before: string | null; only: string | null; limit: number }, Omit<AppChange, 'items'> & { before: string }>(`
        SELECT id,app,name AS "by",kind,count,at,before FROM app_changes
        WHERE account=@account AND undone=0 AND at>@after AND (@only IS NULL OR id=@only)
        AND (@before IS NULL OR rowid < (SELECT rowid FROM app_changes WHERE id=@before AND account=@account))
        ORDER BY rowid DESC LIMIT @limit`)
        .all({ account, after: now - KEEP, before: beforeId ?? null, only: only ?? null, limit })
      return recent.map(({ before, ...change }) => {
        const entries = JSON.parse(before) as Written[]
        const items = entries.filter((w) => w.collection === 'favorites').map((w) => records.favoriteSummary(account, w))
        return { ...change, items }
      })
    },
    /** 每个应用一共存了几条，是不是全是单词 */
    saved: (account: string): Map<string, { saved: number; onlyWords: boolean }> =>
      new Map(
        db
          .prepare<[string, number], { app: string; saved: number; others: number }>("SELECT app, sum(count) AS saved, sum(kind = 'add') AS others FROM app_changes WHERE account = ? AND kind IN ('words', 'add') AND undone = 0 AND at>? GROUP BY app")
          .all(account, Date.now() - KEEP)
          .map((r) => [r.app, { saved: r.saved, onlyWords: r.others === 0 }]),
      ),
  }
}
export type Changes = ReturnType<typeof changesIn>
