import type { AppAnswer, AppAsked } from '@yuibook/shared'
import { Refused } from '../auth/accounts.ts'
import { tokenHash } from '../auth/index.ts'
import type { Db } from '../db/index.ts'

interface Pending {
  account: string
  app: string
  request: string
  previous: string | null
  cancelled: number
  forgotten: number
}
interface Consent {
  id: string
  scopes: string
  resources: string | null
  requestedUserInfoClaims: string | null
  updatedAt: string | null
}
const bad = () => new Refused('badRequest')
const DAY = 24 * 60 * 60 * 1000

/** 不能把异步 OAuth 调用包在同步 SQLite 事务里。准备与提交各自持锁，中间保留可恢复的旧值。 */
export function approvalsIn(db: Db, recover: boolean) {
  const pending = db.prepare<[string], Pending>('SELECT * FROM app_approvals WHERE account = ?')
  const completed = db.prepare<[string, string], { allowed: number }>('SELECT allowed FROM app_receipts WHERE account = ? AND request = ?')
  const current = db.prepare<[string, string], Consent>('SELECT id, scopes, resources, requestedUserInfoClaims, updatedAt FROM oauthConsent WHERE userId = ? AND clientId = ?')
  const finish = db.prepare('DELETE FROM app_approvals WHERE account = ? AND request = ?')
  const version = db.prepare<[string], { version: number }>('SELECT version FROM app_revisions WHERE account = ?')
  const advance = db.prepare('INSERT INTO app_revisions VALUES (?, 1) ON CONFLICT(account) DO UPDATE SET version = version + 1')
  const invalidate = (account: string, forget?: string | true) => {
    advance.run(account)
    db.prepare('UPDATE app_approvals SET cancelled = 1, forgotten = MAX(forgotten, ?) WHERE account = ?').run(forget === true || (!!forget && pending.get(account)?.app === forget) ? 1 : 0, account)
  }

  const restore = db.transaction(({ account, request }: Pick<Pending, 'account' | 'request'>) => {
    const row = pending.get(account)
    if (!row || row.request !== request) return
    const { app, previous, forgotten } = row
    const now = current.get(account, app)
    if (now && (forgotten || !previous)) db.prepare('DELETE FROM oauthConsent WHERE userId = ? AND clientId = ?').run(account, app)
    else if (now && previous && previous !== JSON.stringify(now)) {
      const old = JSON.parse(previous) as Consent
      // 另一台设备已断开的连接不可重建。
      if (old.id !== now.id) throw bad()
      db.prepare('UPDATE oauthConsent SET scopes = @scopes, resources = @resources, requestedUserInfoClaims = @requestedUserInfoClaims, updatedAt = @updatedAt WHERE id = @id').run(old)
    }
    finish.run(account, request)
  }).immediate
  // 单实例同步服务重启时，尚未完成的答复一律按未提交处理。
  if (recover) for (const row of db.prepare<[], Pending>('SELECT * FROM app_approvals').all()) restore(row)

  function status(account: string, query: string): AppAsked['status'] {
    const done = completed.get(account, tokenHash(query))
    if (done) return done.allowed ? 'approved' : 'denied'
    return pending.get(account) ? 'working' : 'new'
  }

  const start = db.transaction((account: string, input: AppAnswer, ask: () => AppAsked) => {
    const expected = ask()
    const { query, revision, scopes, allow, enable } = input
    if (expected.status !== 'new' || revision !== expected.revision || enable !== (allow && !expected.open)) throw bad()
    if (allow !== scopes.length > 0 || scopes.some((s) => !expected.scopes.includes(s)) || new Set(scopes).size !== scopes.length) throw bad()
    const app = new URLSearchParams(query).get('client_id') ?? ''
    const old = current.get(account, app)
    const request = tokenHash(query)
    db.prepare('INSERT INTO app_approvals(account, app, request, previous) VALUES (?, ?, ?, ?)').run(account, app, request, old ? JSON.stringify(old) : null)
    return { account, app, request, expected }
  }).immediate

  const commit = db.transaction(({ account, request, app, expected }: ReturnType<typeof start>, input: AppAnswer, ask: () => AppAsked, code: string | null) => {
    const row = pending.get(account)
    const now = ask()
    if (!row || row.cancelled || row.request !== request || expected.open !== now.open || expected.email !== now.email || expected.name !== now.name || JSON.stringify(now.existing) !== JSON.stringify(expected.existing)) throw bad()
    if (input.allow) {
      if (now.previous.length !== input.scopes.length || now.previous.some((s) => !input.scopes.includes(s))) throw bad()
      if (input.enable) db.prepare('INSERT INTO app_doors(account) VALUES (?)').run(account)
      if (!code) throw bad()
      const hash = tokenHash(code)
      db.prepare("INSERT INTO app_tickets VALUES (?,?,?,'code',?,?)").run(hash, account, app, Date.now() + 600000, hash)
      advance.run(account)
    } else if ((JSON.stringify(current.get(account, app)) ?? null) !== row.previous) throw bad()
    const at = Date.now()
    db.prepare('DELETE FROM app_receipts WHERE at < ?').run(at - DAY)
    db.prepare('INSERT INTO app_receipts VALUES (?, ?, ?, ?)').run(account, request, input.allow ? 1 : 0, at)
    finish.run(account, request)
  }).immediate

  return {
    status,
    invalidate,
    pending: (account: string, app: string) => pending.get(account)?.app === app,
    version: (account: string) => version.get(account)?.version ?? 0,
    async answer(account: string, input: AppAnswer, ask: () => AppAsked, issue: () => Promise<string>) {
      const started = start(account, input, ask)
      try {
        const url = await issue()
        const back = new URL(url)
        const redirect = new URL(new URLSearchParams(input.query).get('redirect_uri') ?? '')
        // 登录跳转、错误页或缺少授权码都不是允许成功。
        if (redirect.origin !== back.origin || redirect.pathname !== back.pathname || (input.allow ? !back.searchParams.get('code') || back.searchParams.has('error') : back.searchParams.get('error') !== 'access_denied')) throw bad()
        commit(started, input, ask, back.searchParams.get('code'))
        return url
      } catch (error) {
        restore(started)
        throw error
      }
    },
  }
}
