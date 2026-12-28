import { type Account, account, type DeviceKind, type LinkInfo, linkInfo, type NewLink, newLink, type People, people, signedIn } from '@yuibook/shared'
import { z } from 'zod'
import { create } from 'zustand'
import { openDiagnostics, report } from '../diagnostics.ts'
import { background, handleFailure } from '../errors.ts'
import { withFiles } from './content/files.ts'
import { dataStore, ledger } from './index.ts'
import { accountHere, changeSpace, claim, enter, hasOwnServer, hasSpace, movedElsewhere, nameHere, SPACE, serverHere, spaces, type Who } from './space.ts'
import { offersSession } from './sync/handshake.ts'
import { startSync, syncNow } from './sync/index.ts'
import { askServer, ServerTrouble, type Trouble, thisIs, troubleOf } from './sync/server.ts'
import { clearPendingNativeSession, commitPendingNativeSession, forgetSession, hasNativeSessionStore, keepSession, pauseNativeSpace, stagePendingNativeSession } from './sync/session.ts'

interface AccountState {
  /** 这台设备上现在用的是谁的那一套。null 是没有登录 */
  here: Who | null
  /** 服务器说的，还没有问到时是 null */
  account: Account | null
  /** 上次没有问到的原因。signedOut 是要重新登录 */
  trouble: Trouble | null
  /** 同步用哪一台服务器。空的是这个网站自己的，见 connection.ts */
  server: string
}
export const useAccount = create<AccountState>(() => ({ here: accountHere(), account: null, trouble: null, server: serverHere() }))

/** 看看登录还在不在、有哪些设备。没有登录就不问，也不打扰 */
export async function refreshAccount(): Promise<void> {
  if (!accountHere()) return
  try {
    useAccount.setState({ here: accountHere(), account: await askServer(account, 'GET', '/api/account'), trouble: null })
    startSync(refreshAccount)
  } catch (e) {
    const trouble = troubleOf(e)
    // 这一页要重新打开了，不用说连不上
    if (trouble === 'moved') return
    handleFailure(e, { area: 'account', code: trouble, level: 'warning', visible: true })
    if (trouble === 'signedOut') {
      void background(
        async () => {
          await pauseNativeSpace(SPACE)
          await forgetSession(serverHere(), { space: SPACE })
        },
        { area: 'account', code: 'account.signout', level: 'warning', recovering: true },
      )
    }
    // 连不上时，上次看到的设备还留着
    useAccount.setState(trouble === 'signedOut' ? { trouble, account: null } : { trouble })
  }
}
/** 打开应用时：别的标签页换了账号，这一页也跟着换 */
export function logHere() {
  const id = accountHere()?.id
  openDiagnostics(nameHere('yuibook.diagnostics') + (id ? `/account/${id}` : '/guest'))
}
export function watchAccount(device: DeviceKind): void {
  thisIs(device)
  // 没有网络时也开始：连上了自己会接着做
  if (accountHere()) startSync(refreshAccount)
  void refreshAccount()
  let leaving = false
  const look = () => {
    if (leaving || !movedElsewhere()) return
    leaving = true
    // 未保存的修改由保存队列提供重试，留在本页。
    void background(
      async () => {
        try {
          await dataStore.confirmed()
        } catch (error) {
          leaving = false
          throw error
        }
        location.reload()
      },
      { area: 'account', code: 'app.reload', level: 'error' },
    )
  }
  addEventListener('storage', look)
  // 睡着的页面收不到别的标签页的消息，从浏览记录里回来的也是。醒来先看一眼
  addEventListener('pageshow', look)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
}

const session = z.object({ user: signedIn })
/** 只在用户主动登录或使用邀请时申请会话。优先使用浏览器的 HttpOnly Cookie。
 * 登录响应里即使有备用值，也只有核实 Cookie 确实未留下、备用值对应本次账号时才写入本机。 */
async function login(path: '/api/auth/sign-in/email' | '/api/links/use', body: unknown): Promise<Who> {
  clearPendingNativeSession()
  const server = serverHere()
  if (movedElsewhere()) throw new ServerTrouble('moved')
  const offer = server && (await offersSession(server))
  if (server !== serverHere() || movedElsewhere()) throw new ServerTrouble('moved')
  let issued: string | null = null
  const receive = (value: string) => {
    issued = value
  }
  try {
    const { user } = await askServer(session, 'POST', path, body, { anyone: true, session: null, offer: offer ? receive : undefined })
    if (!server) return user
    const verify = async (value: string | null) => {
      if (server !== serverHere() || movedElsewhere()) throw new ServerTrouble('moved')
      const profile = await askServer(signedIn, 'GET', '/api/account', undefined, { anyone: true, session: value })
      if (profile.id !== user.id) throw new ServerTrouble('otherAccount')
    }
    try {
      await verify(null)
    } catch (error) {
      if (troubleOf(error) !== 'signedOut') throw error
      if (!issued) throw new ServerTrouble('cookies')
      await verify(issued)
      // 选定最终空间前只暂存原生会话，不提前写入登录前的空间
      await keepSession(server, user.id, issued, { deferNative: true })
      return user
    }
    await forgetSession(server, { keepNative: true })
    if (issued && hasNativeSessionStore()) {
      await verify(issued)
      stagePendingNativeSession(server, user.id, issued)
    }
    return user
  } catch (error) {
    clearPendingNativeSession()
    throw error
  }
}
export const signIn = (email: string, password: string): Promise<Who> => login('/api/auth/sign-in/email', { email, password })
/** 邀请和重设密码的链接是哪一台发的，就只能在哪一台用。这里现在认哪个网址发的 */
export const issuerHere = (): string => serverHere() || location.origin
/**
 * 从贴进来的字里取出那一串。from 是链接上写的主机，和现在用的服务器不是同一台时才有，这时不能发出去。
 * 只贴后面那一段的看不出是谁发的：另选了服务器时要贴整个链接（whole）。
 */
export function codeIn(text: string): { code: string; from?: string; whole?: true } {
  const typed = text.trim()
  const code = typed.replace(/^.*#/s, '')
  if (!code) return { code }
  const before = typed.slice(0, typed.length - code.length).replace(/#$/, '')
  // 有的浏览器复制时不带 https://
  const address = /(\S+)$/.exec(before)?.[1] ?? ''
  const url = /^https?:\/\//i.test(address) ? address : /[.:]/.test(address) ? `${new URL(issuerHere()).protocol}//${address}` : ''
  if (URL.canParse(url)) {
    const { origin, host } = new URL(url)
    return origin === issuerHere() ? { code } : { code, from: host }
  }
  return serverHere() || !hasOwnServer ? { code, whole: true } : { code }
}
export const checkLink = (code: string): Promise<LinkInfo> => askServer(linkInfo, 'POST', '/api/links/check', { code }, { anyone: true })
/** 用链接注册，或者重设密码。做好就登录了 */
export const openLink = (code: string, password: string, email?: string): Promise<Who> => login('/api/links/use', { code, password, ...(email && { email }) })

/** 没登录时自己放进来的东西，示例不算 */
export interface Own {
  books: number
  favorites: number
  personal: boolean
}
async function own(): Promise<Own> {
  const r = dataStore.getState().records
  const { books, favorites } = r
  const changed = [...books.values(), ...r.tags.values(), ...r.notes.values(), ...favorites.values()].some((row) => row.updatedAt > 0)
  const personal = changed || [r.lookups, r.progress, r.bookmarks, r.edits, r.timing_edits, r.words, r.settings].some((rows) => rows.size > 0) || (await hasStoredContent())
  return { personal, books: [...books.values()].filter((b) => !b.sample && b.removedAt === null).length, favorites: [...favorites.values()].filter((f) => !f.sample).length }
}
async function hasStoredContent(): Promise<boolean> {
  return withFiles(async (db) => {
    const counts = await Promise.all([db.files.count(), db.sounds.count(), db.explains.count(), db.answers.count()])
    return counts.some((n) => n > 0) || (await ledger.since('')).length > 0
  })
}
async function moveTo(who: Who | null): Promise<'moving'> {
  // 存完再走；切号或退出前先暂停旧空间原生队列并停播落盘，再将新会话绑定到目标空间（失败则回滚，避免两端不一致）
  await dataStore.confirmed()
  await pauseNativeSpace(SPACE)
  const targetSpace = enter(spaces(), who).now
  let mirrored = false
  if (who) mirrored = await commitPendingNativeSession(targetSpace, who.id)
  else clearPendingNativeSession()
  report({ area: 'account', code: who ? 'account.change' : 'account.signOut', level: 'info' })
  try {
    await changeSpace((s) => enter(s, who))
  } catch (error) {
    if (mirrored) await forgetSession(serverHere(), { space: targetSpace }).catch(() => undefined)
    throw error
  }
  location.assign('/')
  return 'moving'
}
/** 把现在这一套归到这个账号，不用复制，也不用重新打开 */
export async function keepHere(who: Who): Promise<void> {
  await dataStore.confirmed()
  const mirrored = await commitPendingNativeSession(SPACE, who.id)
  try {
    await changeSpace((s) => claim(s, who))
  } catch (error) {
    if (mirrored) await forgetSession(serverHere(), { space: SPACE }).catch(() => undefined)
    throw error
  }
  logHere()
  report({ area: 'account', code: 'account.signIn', level: 'info' })
  useAccount.setState({ here: accountHere() })
  await refreshAccount()
}
/** 不放进去：账号用新的一套，这一套留给没登录的时候 */
export const startEmpty = (who: Who): Promise<'moving'> => moveTo(who)

/**
 * 登录成了以后，这台设备上用哪一套：
 * done 是已经好了；moving 是正在重新打开；不然就是这台设备上有自己的东西，要问放不放进这个账号。
 */
export async function settle(who: Who): Promise<'done' | 'moving' | Own> {
  const here = accountHere()
  if (here?.id === who.id) {
    await commitPendingNativeSession(SPACE, who.id)
    await refreshAccount()
    return 'done'
  }
  if (here || hasSpace(spaces(), who.id)) return moveTo(who)
  const mine = await own()
  if (mine.books || mine.favorites || mine.personal) return mine
  await keepHere(who)
  return 'done'
}
/** 已退出和本次退出成功的结果相同。at 是从另一台退出，last 是别的请求都断开以后才说的，见 connection.ts */
export async function leaveSession(how: { anyone?: boolean; at?: string; last?: boolean } = {}): Promise<void> {
  clearPendingNativeSession()
  const server = how.at ?? serverHere()
  if (!how.at) await pauseNativeSpace(SPACE)
  try {
    await askServer(null, 'POST', '/api/auth/sign-out', {}, how)
  } catch (e) {
    if (troubleOf(e) !== 'signedOut') throw e
  }
  await forgetSession(server, { space: SPACE })
}
/** 问放不放进去时关掉了：当作没有登录过 */
export const giveUp = (): Promise<void> => {
  clearPendingNativeSession()
  return background(leaveSession({ anyone: true }), { area: 'account', code: 'account.signout', level: 'error' })
}
/** 退出登录。这个账号的东西还留在这台设备上，再登录就看得到 */
export async function signOut(): Promise<'moving'> {
  // 刚改的先交上去。交不了的留在这台设备上，下次登录再交
  await dataStore.confirmed()
  await syncNow()
  await leaveSession()
  return moveTo(null)
}
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await askServer(null, 'POST', '/api/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true })
  await refreshAccount()
}
export async function signOutDevice(id: string): Promise<void> {
  await askServer(null, 'DELETE', `/api/account/devices/${encodeURIComponent(id)}`)
  await refreshAccount()
}

/** 管理员用的 */
export const admin = {
  people: (): Promise<People> => askServer(people, 'GET', '/api/people'),
  invite: (): Promise<NewLink> => askServer(newLink, 'POST', '/api/invites', {}),
  removeInvite: (id: string): Promise<null> => askServer(null, 'DELETE', `/api/invites/${encodeURIComponent(id)}`),
  resetLink: (id: string): Promise<NewLink> => askServer(newLink, 'POST', `/api/people/${encodeURIComponent(id)}/reset`, {}),
}
