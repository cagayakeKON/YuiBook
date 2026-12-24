import type { Account, DeviceKind, People, Problem } from '@yuibook/shared'
import type { Apps } from '../apps/apps.ts'
import type { Db } from '../db/index.ts'
import type { Bell } from '../sync/bell.ts'
import type { Auth } from './index.ts'
import type { Links } from './links.ts'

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

  async function join(code: string, email: string, password: string): Promise<string> {
    const link = links.find(code)
    if (link?.kind !== 'invite') throw new Refused('link')
    const { internalAdapter, password: secret } = await auth.$context
    const taken = async () => !!(await internalAdapter.findUserByEmail(email))
    if (await taken()) throw new Refused('taken')
    const hash = await secret.hash(password)
    if (!links.take(link)) throw new Refused('link')
    let id = ''
    try {
      id = (await internalAdapter.createUser({ email, name: email, admin: link.admin === 1 }, { method: 'email-password' })).id
      await internalAdapter.linkAccount({ userId: id, accountId: id, providerId: 'credential', password: hash })
    } catch (e) {
      // 没有做成就像没有来过，链接还能再用
      if (id) await internalAdapter.deleteUser(id)
      links.giveBack(link)
      throw !id && (await taken()) ? new Refused('taken') : e
    }
    return email
  }
  async function reset(code: string, password: string): Promise<string> {
    const link = links.find(code)
    if (link?.kind !== 'reset' || !link.user_id) throw new Refused('link')
    const { internalAdapter, password: secret } = await auth.$context
    const user = await internalAdapter.findUserById(link.user_id)
    if (!user) throw new Refused('link')
    const hash = await secret.hash(password)
    if (!links.take(link)) throw new Refused('link')
    await internalAdapter.updatePassword(user.id, hash)
    // 所有设备都要重新登录，外面的应用也要重新连
    await internalAdapter.deleteUserSessions(user.id)
    apps.disconnectAll(user.id)
    return user.email
  }

  return {
    /** 用链接：注册或者重设密码。返回是哪个邮箱，接着登录 */
    async useLink(code: string, email: string | undefined, password: string): Promise<string> {
      if (links.find(code)?.kind === 'reset') return reset(code, password)
      if (!links.find(code)) throw new Refused('link')
      if (!email) throw new Refused('badRequest')
      return join(code, email, password)
    },
    linkInfo(code: string) {
      const link = links.find(code)
      if (!link) throw new Refused('link')
      if (link.kind === 'invite') return { kind: 'invite' as const }
      const user = db.prepare<[string | null], { email: string }>('SELECT email FROM user WHERE id = ?').get(link.user_id)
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
