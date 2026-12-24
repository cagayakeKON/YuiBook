import type { Account, DeviceKind, People, Problem } from '@yuibook/shared'
import type { Apps } from '../apps/apps.ts'
import type { Db } from '../db/index.ts'
import type { Bell } from '../sync/bell.ts'
import type { Auth } from './index.ts'
import type { Link, Links } from './links.ts'

/** 不行，并且说得出原因。交给 app.ts 变成回答 */
export class Refused extends Error {
  readonly problem: Problem
  constructor(problem: Problem) {
    super(problem)
    this.problem = problem
  }
}

export interface Me {
  id: string
  email: string
  admin: boolean
  /** 这次登录的编号，也就是这台设备 */
  session: string
}
/** 多久记一次“刚用过” */
const SEEN = 5 * 60 * 1000

export function accountsIn(db: Db, auth: Auth, links: Links, bell: Bell, apps: Apps) {
  const isIn = db.prepare('SELECT 1 FROM session WHERE id = ? AND userId = ? AND expiresAt > ?')
  const seen = db.prepare('UPDATE session SET seenAt = ? WHERE id = ? AND seenAt < ?')

  // 只在链接这条路直接写 Better Auth 的表。密码和编号由它生成，登录和会话创建仍走它的接口。
  // SQLite 事务中不能 await，否则别的请求也可能被一起提交或回滚。
  const taken = db.prepare('SELECT 1 FROM user WHERE email = ?')
  const findUser = db.prepare<[string | null], { email: string }>('SELECT email FROM user WHERE id = ?')
  const createUser = db.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, admin) VALUES (@id, @email, @email, 0, @at, @at, @admin)')
  const credential = db.prepare("INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (@account, @id, 'credential', @id, @hash, @at, @at)")
  const changePassword = db.prepare("UPDATE account SET password = @hash, updatedAt = @at WHERE userId = @id AND providerId = 'credential' AND accountId = @id")
  const endSessions = db.prepare('DELETE FROM session WHERE userId = ?')
  const join = db.transaction((link: Link, email: string, hash: string, id: string, account: string): string => {
    if (!links.take(link)) throw new Refused('link')
    if (taken.get(email)) throw new Refused('taken')
    const at = new Date().toISOString()
    createUser.run({ id, email, at, admin: link.admin })
    credential.run({ id, account, hash, at })
    return email
  }).immediate
  const reset = db.transaction((link: Link, hash: string): string => {
    const id = link.user_id
    const user = findUser.get(id)
    if (!id || !user || !links.take(link)) throw new Refused('link')
    if (changePassword.run({ hash, id, at: new Date().toISOString() }).changes !== 1) throw new Refused('broken')
    endSessions.run(id)
    apps.disconnectAll(id)
    return user.email
  }).immediate

  return {
    /** 用链接：注册或者重设密码。返回是哪个邮箱，接着登录 */
    async useLink(code: string, email: string | undefined, password: string): Promise<string> {
      const link = links.find(code)
      if (!link) throw new Refused('link')
      const { generateId, password: secret } = await auth.$context
      if (link.kind === 'reset') return reset(link, await secret.hash(password))
      if (!email) throw new Refused('badRequest')
      if (taken.get(email)) throw new Refused('taken')
      const id = generateId({ model: 'user' })
      const account = generateId({ model: 'account' })
      if (!id || !account) throw new Refused('broken')
      return join(link, email, await secret.hash(password), id, account)
    },
    linkInfo(code: string) {
      const link = links.find(code)
      if (!link) throw new Refused('link')
      if (link.kind === 'invite') return { kind: 'invite' as const }
      const user = findUser.get(link.user_id)
      if (!user) throw new Refused('link')
      return { kind: 'reset' as const, email: user.email }
    },
    /** 这台设备还登录着吗 */
    isIn: (me: Me): boolean => isIn.get(me.session, me.id, new Date().toISOString()) !== undefined,
    touch: (me: Me, now = Date.now()): void => void seen.run(now, me.session, now - SEEN),
    view(me: Me): Account {
      const rows = db.prepare<[string, string], { id: string; device: DeviceKind; seenAt: number }>('SELECT id, device, seenAt FROM session WHERE userId = ? AND expiresAt > ? ORDER BY seenAt DESC').all(me.id, new Date().toISOString())
      const devices = rows.map((r) => ({ id: r.id, kind: r.device, seenAt: r.seenAt, current: r.id === me.session }))
      return { id: me.id, email: me.email, admin: me.admin, devices: devices.sort((a, b) => Number(b.current) - Number(a.current)) }
    },
    /** 让一台设备退出。只能是自己的 */
    signOutDevice(me: Me, id: string): void {
      if (db.prepare('DELETE FROM session WHERE id = ? AND userId = ?').run(id, me.id).changes !== 1) throw new Refused('notFound')
      // 那台设备开着的连接马上断开
      bell.ring(me.id)
    },
    people(): People {
      const rows = db.prepare<[], { id: string; email: string; admin: number; createdAt: string }>('SELECT id, email, admin, createdAt FROM user ORDER BY createdAt').all()
      return {
        people: rows.map((r) => ({ id: r.id, email: r.email, admin: r.admin === 1, createdAt: Date.parse(r.createdAt) })),
        invites: links.invites().map((l) => ({ id: l.id, createdAt: l.created_at, expiresAt: l.expires_at })),
      }
    },
    invite: (admin = false) => links.create({ kind: 'invite', admin }),
    resetLink(by: { id: string } | { email: string }) {
      const [field, value] = 'id' in by ? ['id', by.id] : ['email', by.email.trim().toLowerCase()]
      const user = db.prepare<[string], { id: string }>(`SELECT id FROM user WHERE ${field} = ?`).get(value as string)
      if (!user) throw new Refused('notFound')
      return links.create({ kind: 'reset', userId: user.id })
    },
    removeInvite(id: string): void {
      if (!links.removeInvite(id)) throw new Refused('notFound')
    },
  }
}
export type Accounts = ReturnType<typeof accountsIn>
