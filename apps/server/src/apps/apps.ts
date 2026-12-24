import { type AppAsked, type AppScope, type AppsView, appScopes, type ConnectedApp, isLocalAddress } from '@yuibook/shared'
import { type Me, Refused } from '../auth/accounts.ts'
import { mcpAddress, tokenHash } from '../auth/index.ts'
import type { Db } from '../db/index.ts'
import type { Changes } from '../mcp/changes.ts'
import { approvalsIn } from './approval.ts'
import { companyOf, keepsToken, siteOf } from './sites.ts'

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
}

/** 哪个账号连着哪些应用。登记、同意、令牌这几张表是 Better Auth 建的，这里只读和删 */
export function appsIn(db: Db, url: string, changes: Changes) {
  const approvals = approvalsIn(db)
  const client = db.prepare<[string], Client>('SELECT clientId, name, redirectUris, userId FROM oauthClient WHERE clientId = ? AND coalesce(disabled, 0) = 0')
  const consent = db.prepare<[string, string], { scopes: string }>('SELECT scopes FROM oauthConsent WHERE userId = ? AND clientId = ?')
  const isOpen = db.prepare<[string]>('SELECT 1 FROM app_doors WHERE account = ?')
  const used = db.prepare('INSERT INTO app_uses (account, app, used_at) VALUES (?, ?, ?) ON CONFLICT (account, app) DO UPDATE SET used_at = excluded.used_at')
  const tokens = ['oauthRefreshToken', 'oauthAccessToken', 'oauthConsent'].map((table) => db.prepare(`DELETE FROM ${table} WHERE userId = ? AND clientId = ?`))
  const open = (account: string): boolean => isOpen.get(account) !== undefined

  const forget = db.transaction((account: string, app: string): void => {
    for (const statement of tokens) statement.run(account, app)
    db.prepare('DELETE FROM app_uses WHERE account = ? AND app = ?').run(account, app)
    // 手动登记的是这个账号自己的，断开就不要了
    db.prepare('DELETE FROM oauthClient WHERE clientId = ? AND userId = ?').run(app, account)
  })

  return {
    open,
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
          AND (EXISTS (SELECT 1 FROM oauthRefreshToken r WHERE r.userId = o.userId AND r.clientId = o.clientId AND r.revoked IS NULL AND datetime(r.expiresAt) > datetime('now'))
            OR EXISTS (SELECT 1 FROM oauthAccessToken a WHERE a.userId = o.userId AND a.clientId = o.clientId AND datetime(a.expiresAt) > datetime('now'))
            OR datetime(o.updatedAt) >= datetime('now', '-1 hour'))
        ORDER BY c.clientId`,
        )
        .all(me.id, app.clientId)
        .map((c) => ({ name: nameOf(c), scopes: scopesIn(list(c.scopes)) }))
        .filter((entry) => entry.scopes.length)
      const previous = scopesIn(list(consent.get(me.id, app.clientId)?.scopes ?? null))
      const snapshot = { name: nameOf(app), site: isLocalAddress(redirect) ? null : siteOf(redirect), company: companyOf(redirect, app.clientId), scopes: scopesIn(params.get('scope')?.split(' ') ?? []), email: me.email, open: open(me.id), previous, existing }
      const revision = tokenHash(JSON.stringify([me.id, query, snapshot, approvals.version(me.id)]))
      return { ...snapshot, revision, status: approvals.status(me.id, query) }
    },

    /** 每个请求都查一遍：断开、关掉总开关以后，已经发出去的令牌马上没有用 */
    caller(account: string, app: string, scopes: readonly string[], now = Date.now()): Caller | null {
      const allowed = consent.get(account, app)
      const found = client.get(app)
      if (!allowed || !found || !open(account) || approvals.pending(account, app)) return null
      used.run(account, app, now)
      const granted = list(allowed.scopes)
      return { account, app, name: nameOf(found), scopes: scopesIn(scopes.filter((s) => granted.includes(s))) }
    },

    view(account: string): AppsView {
      const rows = db
        .prepare<{ account: string }, Client & { scopes: string | null; usedAt: number | null }>(
          `SELECT c.clientId, c.name, c.redirectUris, c.userId, o.scopes, u.used_at AS usedAt FROM oauthClient c
          LEFT JOIN oauthConsent o ON o.clientId = c.clientId AND o.userId = @account
          LEFT JOIN app_uses u ON u.app = c.clientId AND u.account = @account
          WHERE o.id IS NOT NULL OR c.userId = @account ORDER BY coalesce(u.used_at, 0) DESC, c.name`,
        )
        .all({ account })
      const saved = changes.saved(account)
      const apps = rows.filter((r) => !approvals.pending(account, r.clientId)).map((r): ConnectedApp => ({ id: r.clientId, name: nameOf(r), scopes: scopesIn(list(r.scopes)), usedAt: r.usedAt, ...(saved.get(r.clientId) ?? { saved: 0, onlyWords: true }), waiting: r.scopes === null }))
      return { open: open(account), address: mcpAddress(url), apps, changes: changes.recent(account) }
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
      db.prepare(
        `DELETE FROM oauthClient WHERE userId IS NULL AND createdAt < ?
        AND NOT EXISTS (SELECT 1 FROM oauthConsent o WHERE o.clientId = oauthClient.clientId)
        AND NOT EXISTS (SELECT 1 FROM oauthRefreshToken t WHERE t.clientId = oauthClient.clientId)
        AND NOT EXISTS (SELECT 1 FROM oauthAccessToken t WHERE t.clientId = oauthClient.clientId)`,
      ).run(new Date(now - DAY).toISOString())
    },

    /**
     * 换新令牌以后，有的应用还要接着用原来的那一把：把原来的放回去，期限用新的，新的不要。
     * 返回 true 就是放回去了，回答里也要写原来的那一把。
     */
    keepToken: db.transaction((given: string, made: string): boolean => {
      const row = db.prepare<[string], { id: string; redirectUris: string }>('SELECT t.id, c.redirectUris FROM oauthRefreshToken t JOIN oauthClient c ON c.clientId = t.clientId WHERE t.token = ?').get(tokenHash(given))
      if (!row || !keepsToken(list(row.redirectUris))) return false
      const next = db.prepare<[string], { id: string; expiresAt: string }>('SELECT id, expiresAt FROM oauthRefreshToken WHERE token = ?').get(tokenHash(made))
      if (next) {
        db.prepare('DELETE FROM oauthRefreshToken WHERE id = ?').run(next.id)
        db.prepare('UPDATE oauthRefreshToken SET revoked = NULL, rotatedAt = NULL, rotationReplayResponse = NULL, rotationReplayExpiresAt = NULL, expiresAt = ? WHERE id = ?').run(next.expiresAt, row.id)
      }
      return true
    }),
  }
}
export type Apps = ReturnType<typeof appsIn>
