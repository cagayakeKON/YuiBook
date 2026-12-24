import { type Account, account, type DeviceKind, type LinkInfo, linkInfo, type NewLink, newLink, type People, people, signedIn } from '@yuibook/shared'
import { z } from 'zod'
import { create } from 'zustand'
import { dataStore } from './index.ts'
import { accountHere, changeSpace, claim, enter, hasSpace, movedElsewhere, spaces, type Who } from './space.ts'
import { startSync, syncNow } from './sync/index.ts'
import { askServer, type Trouble, thisIs, troubleOf } from './sync/server.ts'

interface AccountState {
  /** 这台设备上现在用的是谁的那一套。null 是没有登录 */
  here: Who | null
  /** 服务器说的，还没有问到时是 null */
  account: Account | null
  /** 上次没有问到的原因。signedOut 是要重新登录 */
  trouble: Trouble | null
}
export const useAccount = create<AccountState>(() => ({ here: accountHere(), account: null, trouble: null }))

/** 看看登录还在不在、有哪些设备。没有登录就不问，也不打扰 */
export async function refreshAccount(): Promise<void> {
  if (!accountHere()) return
  try {
    useAccount.setState({ here: accountHere(), account: await askServer(account, 'GET', '/api/account'), trouble: null })
    startSync(refreshAccount)
  } catch (e) {
    const trouble = troubleOf(e)
    // 连不上时，上次看到的设备还留着
    useAccount.setState(trouble === 'signedOut' ? { trouble, account: null } : { trouble })
  }
}
/** 打开应用时：别的标签页换了账号，这一页也跟着换 */
export function watchAccount(device: DeviceKind): void {
  thisIs(device)
  // 没有网络时也开始：连上了自己会接着做
  if (accountHere()) startSync(refreshAccount)
  void refreshAccount()
  addEventListener('storage', () => movedElsewhere() && location.reload())
}

const session = z.object({ user: signedIn })
export const signIn = async (email: string, password: string): Promise<Who> => (await askServer(session, 'POST', '/api/auth/sign-in/email', { email, password }, { anyone: true })).user
/** 从链接里取出那一串。整个链接贴进来，或者只贴后面那一段都行 */
export const codeIn = (text: string): string => text.trim().replace(/^.*#/s, '')
export const checkLink = (code: string): Promise<LinkInfo> => askServer(linkInfo, 'POST', '/api/links/check', { code }, { anyone: true })
/** 用链接注册，或者重设密码。做好就登录了 */
export const openLink = async (code: string, password: string, email?: string): Promise<Who> => (await askServer(session, 'POST', '/api/links/use', { code, password, ...(email && { email }) }, { anyone: true })).user

/** 没登录时自己放进来的东西，示例不算 */
export interface Own {
  books: number
  favorites: number
}
function own(): Own {
  const { books, favorites } = dataStore.getState().records
  return { books: [...books.values()].filter((b) => !b.sample && b.removedAt === null).length, favorites: [...favorites.values()].filter((f) => !f.sample).length }
}
async function moveTo(who: Who | null): Promise<'moving'> {
  // 存完再走。换账号要重新打开页面
  await dataStore.settled()
  changeSpace((s) => enter(s, who))
  location.assign('/')
  return 'moving'
}
/** 把现在这一套归到这个账号，不用复制，也不用重新打开 */
export async function keepHere(who: Who): Promise<void> {
  changeSpace((s) => claim(s, who))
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
    await refreshAccount()
    return 'done'
  }
  if (here || hasSpace(spaces(), who.id)) return moveTo(who)
  const mine = own()
  if (mine.books || mine.favorites) return mine
  await keepHere(who)
  return 'done'
}
/** 问放不放进去时关掉了：当作没有登录过 */
export const giveUp = (): Promise<unknown> => askServer(null, 'POST', '/api/auth/sign-out', {}, { anyone: true }).catch(() => undefined)
/** 退出登录。这个账号的东西还留在这台设备上，再登录就看得到 */
export async function signOut(): Promise<'moving'> {
  try {
    // 刚改的先交上去。交不了的留在这台设备上，下次登录再交
    await dataStore.settled()
    await syncNow()
    await askServer(null, 'POST', '/api/auth/sign-out', {})
  } catch (e) {
    if (troubleOf(e) !== 'signedOut') throw e
  }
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
