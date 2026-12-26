import { type AppAsked, type AppScope, type AppsView, appScopes, type ConnectedApp, isLocalAddress } from '@yuibook/shared'
import { type Me, Refused } from '../auth/accounts.ts'
import { mcpAddress, tokenHash } from '../auth/index.ts'
import type { Db } from '../db/index.ts'
import type { Changes } from '../mcp/changes.ts'
import { approvalsIn } from './approval.ts'
import { companyOf, siteOf } from './sites.ts'

interface Client {
  clientId: string
  name: string | null
  redirectUris: string
  userId: string | null
}
const DAY = 24 * 3600 * 1000
const list = (text: string | null): string[] => (text ? (JSON.parse(text) as string[]) : [])
const scopesIn = (words: readonly string[]): AppScope[] => appScopes.filter((s) => words.includes(s))
/** 名字是应用自己说的，太长的截掉，换行和看不见的字去掉 */
const nameOf = (c: Pick<Client, 'name' | 'clientId'>): string =>
  (c.name ?? '')
    .replace(/[\p{C}\s]+/gu, ' ')
    .trim()
    .slice(0, 40) ||
  (siteOf(c.clientId) ?? c.clientId.slice(0, 12))

/** 一个应用正在替谁做事 */
export interface Caller {
  account: string
  app: string
  name: string
  scopes: AppScope[]
  stillAllowed?: () => boolean
}

/** 哪个账号连着哪些应用。登记、同意、令牌这几张表是 Better Auth 建的，这里只读和删 */
export function appsIn(db: Db, url: string, changes: Changes, recover = true) {
  const approvals = approvalsIn(db, recover)
  type Ticket = { account: string; app: string; kind: string; until_ms: number; grant_id: string }
  const ticket = db.prepare<[string, number], Ticket>('SELECT * FROM app_tickets WHERE hash=? AND until_ms>?')
  const active = db.prepare('SELECT 1 FROM app_tickets WHERE account=? AND app=? AND until_ms>? LIMIT 1')
  // 老版本已签发的、仍有效的刷新令牌可换领新票据。没有签发记录的旧 JWT 必须先刷新。
  if (recover && !db.prepare("SELECT 1 FROM facts WHERE name='tickets'").get())
    db.transaction(() => {
      db.exec(`INSERT OR IGNORE INTO app_tickets SELECT token,userId,clientId,'refresh',unixepoch(expiresAt)*1000,token FROM oauthRefreshToken WHERE revoked IS NULL AND userId IS NOT NULL AND unixepoch(expiresAt)>unixepoch();
      INSERT OR IGNORE INTO facts VALUES('tickets','1')`)
    }).immediate()
  const client = db.prepare<[string], Client>('SELECT clientId, name, redirectUris, userId FROM oauthClient WHERE clientId = ? AND coalesce(disabled, 0) = 0')
  const consent = db.prepare<[string, string], { scopes: string }>('SELECT scopes FROM oauthConsent WHERE userId = ? AND clientId = ?')
  const isOpen = db.prepare<[string]>('SELECT 1 FROM app_doors WHERE account = ?')
  const used = db.prepare('INSERT INTO app_uses (account, app, used_at) VALUES (?, ?, ?) ON CONFLICT (account, app) DO UPDATE SET used_at = excluded.used_at')
  const tokens = ['oauthRefreshToken', 'oauthAccessToken', 'oauthConsent'].map((table) => db.prepare(`DELETE FROM ${table} WHERE userId = ? AND clientId = ?`))
  const open = (account: string): boolean => isOpen.get(account) !== undefined

  const forget = db.transaction((account: string, app: string): void => {
    db.prepare('DELETE FROM app_tickets WHERE account=? AND app=?').run(account, app)
    for (const statement of tokens) statement.run(account, app)
    db.prepare('DELETE FROM app_uses WHERE account = ? AND app = ?').run(account, app)
    // 手动登记的是这个账号自己的，断开就不要了
    db.prepare('DELETE FROM oauthClient WHERE clientId = ? AND userId = ?').run(app, account)
  })

  return {
    open,
    exchange(hash: string, kind: string) {
      const parent = ticket.get(hash, Date.now())
      if (!parent || parent.kind !== kind || approvals.pending(parent.account, parent.app)) return null
      return { ...parent, hash, on: open(parent.account) }
    },
    // 两次检查间授权可能被断开。子令牌只能来自同一条仍有效的签发记录。
    issued: db.transaction((parent: Ticket & { hash: string; on: boolean }, made: { access_token: string; expires_in?: number; refresh_token?: string }) => {
      const now = Date.now()
      if (ticket.get(parent.hash, now)?.grant_id !== parent.grant_id || !consent.get(parent.account, parent.app)) return false
      const cap = parent.on && open(parent.account) ? now + 90 * DAY : parent.until_ms
      const add = db.prepare('INSERT OR IGNORE INTO app_tickets VALUES (?,?,?,?,?,?)')
      add.run(tokenHash(made.access_token), parent.account, parent.app, 'access', Math.min(cap, now + (made.expires_in ?? 3600) * 1000), parent.grant_id)
      if (made.refresh_token) add.run(tokenHash(made.refresh_token), parent.account, parent.app, 'refresh', cap, parent.grant_id)
      if (parent.kind === 'code') db.prepare('DELETE FROM app_tickets WHERE hash=?').run(parent.hash)
      else db.prepare('UPDATE app_tickets SET until_ms=min(until_ms,?) WHERE hash=?').run(now + 30000, parent.hash)
      return true
    }).immediate,
    revoke(hash: string, clientId: string | null) {
      const item = ticket.get(hash, Date.now())
      if (!item || (clientId && item.app !== clientId)) return
      if (item.kind === 'refresh') db.prepare('DELETE FROM app_tickets WHERE grant_id=? AND account=? AND app=?').run(item.grant_id, item.account, item.app)
      else if (item.kind === 'access') db.prepare('DELETE FROM app_tickets WHERE hash=?').run(hash)
    },
    answer: approvals.answer,
    setOpen: db.transaction((account: string, on: boolean): void => {
      approvals.invalidate(account)
      db.prepare(on ? 'INSERT OR IGNORE INTO app_doors (account) VALUES (?)' : 'DELETE FROM app_doors WHERE account = ?').run(account)
    }).immediate,

    /** 授权画面上写什么。query 是跳过来时网址里的那一串 */
    asked(me: Me, query: string): AppAsked {
      const params = new URLSearchParams(query)
      const app = client.get(params.get('client_id') ?? '')
      const redirect = params.get('redirect_uri') ?? ''
      // 画面上写的网站一定要是真的会跳过去的。手动登记的只给登记的那个人用
      if (!app || (app.userId && app.userId !== me.id) || !list(app.redirectUris).some((r) => r === redirect || (isLocalAddress(r) && isLocalAddress(redirect)))) throw new Refused('notFound')
      const existing = db
        .prepare<[string, string], Client & { scopes: string }>(
          `SELECT c.clientId, c.name, o.scopes FROM oauthConsent o JOIN oauthClient c ON o.clientId = c.clientId
        WHERE o.userId = ? AND o.clientId <> ? AND coalesce(c.disabled, 0) = 0
        ORDER BY c.clientId`,
        )
        .all(me.id, app.clientId)
        .filter((c) => active.get(me.id, c.clientId, Date.now()))
        .map((c) => ({ name: nameOf(c), scopes: scopesIn(list(c.scopes)) }))
        .filter((entry) => entry.scopes.length)
      const previous = !active.get(me.id, app.clientId, Date.now()) && !approvals.pending(me.id, app.clientId) ? [] : scopesIn(list(consent.get(me.id, app.clientId)?.scopes ?? null))
      const snapshot = { name: nameOf(app), site: isLocalAddress(redirect) ? null : siteOf(redirect), company: companyOf(redirect, app.clientId), scopes: scopesIn(params.get('scope')?.split(' ') ?? []), email: me.email, open: open(me.id), previous, existing }
      const revision = tokenHash(JSON.stringify([me.id, query, snapshot, approvals.version(me.id)]))
      return { ...snapshot, revision, status: approvals.status(me.id, query) }
    },

    /** 每个请求都查一遍：断开、关掉总开关以后，已经发出去的令牌马上没有用 */
    caller(account: string, app: string, scopes: readonly string[], hash: string, now = Date.now()): Caller | null {
      const grant = ticket.get(hash, now)
      if (grant?.kind !== 'access' || grant.app !== app || grant.account !== account) return null
      const allowed = consent.get(account, app)
      const found = client.get(app)
      if (!allowed || !found || !open(account) || approvals.pending(account, app)) return null
      used.run(account, app, now)
      const granted = list(allowed.scopes)
      const stillAllowed = () => ticket.get(hash, Date.now())?.grant_id === grant.grant_id && open(account) && !!client.get(app) && !approvals.pending(account, app) && consent.get(account, app)?.scopes === allowed.scopes
      return { account, app, name: nameOf(found), scopes: scopesIn(scopes.filter((s) => granted.includes(s))), stillAllowed }
    },

    view(account: string, before?: string, only?: string): AppsView {
      const rows = db
        .prepare<{ account: string }, Client & { scopes: string | null; usedAt: number | null }>(
          `SELECT c.clientId, c.name, c.redirectUris, c.userId, o.scopes, u.used_at AS usedAt FROM oauthClient c
          LEFT JOIN oauthConsent o ON o.clientId = c.clientId AND o.userId = @account
          LEFT JOIN app_uses u ON u.app = c.clientId AND u.account = @account
          WHERE o.id IS NOT NULL OR c.userId = @account ORDER BY coalesce(u.used_at, 0) DESC, c.name`,
        )
        .all({ account })
      const saved = changes.saved(account)
      const apps = rows
        .filter((r) => !approvals.pending(account, r.clientId) && (r.scopes === null || active.get(account, r.clientId, Date.now())))
        .map((r): ConnectedApp => ({ id: r.clientId, name: nameOf(r), scopes: scopesIn(list(r.scopes)), usedAt: r.usedAt, ...(saved.get(r.clientId) ?? { saved: 0, onlyWords: true }), waiting: r.scopes === null }))
      const page = changes.recent(account, Date.now(), before, only, 21)
      return { open: open(account), address: mcpAddress(url), apps, changes: page.slice(0, 20), hasOlder: page.length > 20 }
    },

    disconnect(account: string, app: string): void {
      if (!consent.get(account, app) && client.get(app)?.userId !== account) throw new Refused('notFound')
      approvals.invalidate(account, app)
      forget(account, app)
    },
    /** 重设了密码：可能有别人进来过，连着的应用也全部断开 */
    disconnectAll(account: string): void {
      approvals.invalidate(account, true)
      for (const { clientId } of db.prepare<[string], { clientId: string }>('SELECT clientId FROM oauthConsent WHERE userId = ?').all(account)) forget(account, clientId)
    },

    /** 登记了一天还没有人同意的，删掉 */
    sweep(now = Date.now()): void {
      db.prepare('DELETE FROM app_tickets WHERE until_ms<=?').run(now)
      db.prepare('DELETE FROM app_receipts WHERE at<=?').run(now - DAY)
      db.prepare(
        `DELETE FROM oauthClient WHERE userId IS NULL AND createdAt < ?
        AND NOT EXISTS (SELECT 1 FROM oauthConsent o WHERE o.clientId = oauthClient.clientId)
        AND NOT EXISTS (SELECT 1 FROM oauthRefreshToken t WHERE t.clientId = oauthClient.clientId)
        AND NOT EXISTS (SELECT 1 FROM oauthAccessToken t WHERE t.clientId = oauthClient.clientId)`,
      ).run(new Date(now - DAY).toISOString())
    },
  }
}
export type Apps = ReturnType<typeof appsIn>
