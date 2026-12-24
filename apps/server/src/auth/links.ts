import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { NewLink } from '@yuibook/shared'
import type { Db } from '../db/index.ts'

const DAY = 24 * 3600 * 1000
/** 能用多久 */
const LASTS = { invite: 7 * DAY, reset: DAY } as const

export interface Link {
  id: string
  kind: 'invite' | 'reset'
  admin: 0 | 1
  user_id: string | null
  created_at: number
  expires_at: number
}
type Wanted = { kind: 'invite'; admin?: boolean } | { kind: 'reset'; userId: string }

const hashOf = (code: string) => createHash('sha256').update(code).digest('hex')

/** 一次性的链接：邀请注册、重设密码 */
export function linksIn(db: Db, url: string) {
  const insert = db.prepare('INSERT INTO links (id, hash, kind, admin, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const find = db.prepare<[string, number], Link>('SELECT * FROM links WHERE hash = ? AND used_at IS NULL AND expires_at > ?')
  const take = db.prepare('UPDATE links SET used_at = ? WHERE id = ? AND used_at IS NULL')
  return {
    create(wanted: Wanted, now = Date.now()): NewLink {
      const id = randomUUID()
      const code = randomBytes(24).toString('base64url')
      const expiresAt = now + LASTS[wanted.kind]
      // 重设的只留最新的一个
      if (wanted.kind === 'reset') db.prepare("DELETE FROM links WHERE kind = 'reset' AND user_id = ?").run(wanted.userId)
      insert.run(id, hashOf(code), wanted.kind, wanted.kind === 'invite' && wanted.admin ? 1 : 0, wanted.kind === 'reset' ? wanted.userId : null, now, expiresAt)
      // 写在 # 后面，浏览器不会发给服务器，也就不会进访问记录
      return { id, url: `${url}/link#${code}`, expiresAt }
    },
    find: (code: string, now = Date.now()): Link | undefined => find.get(hashOf(code), now),
    /** 占住。两个人同时用一个链接，只有一个人占得到 */
    take: (link: Link, now = Date.now()): boolean => take.run(now, link.id).changes === 1,
    /** 没有做成，还给它 */
    giveBack: (link: Link): void => void db.prepare('UPDATE links SET used_at = NULL WHERE id = ?').run(link.id),
    invites: (now = Date.now()): Link[] => db.prepare<[number], Link>("SELECT * FROM links WHERE kind = 'invite' AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC").all(now),
    removeInvite: (id: string): boolean => db.prepare("DELETE FROM links WHERE id = ? AND kind = 'invite' AND used_at IS NULL").run(id).changes === 1,
  }
}
export type Links = ReturnType<typeof linksIn>
