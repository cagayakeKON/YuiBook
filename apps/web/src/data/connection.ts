import { type AddressTrouble, isLoopback, readAddress } from '@yuibook/shared'
import { report } from '../diagnostics.ts'
import { leaveSession, refreshAccount, useAccount } from './account.ts'
import { dataStore } from './index.ts'
import { accountHere, changeSpace, SPACE, serverHere, spaces, switchTo, usedServers } from './space.ts'
import { isChecked } from './sync/handshake.ts'
import { startSync, stopSync, syncNow, useSync } from './sync/index.ts'
import { hangUp, isNetwork, pickUp, ServerTrouble } from './sync/server.ts'
import { clearPendingNativeSession, forgetSession, pauseNativeSpace } from './sync/session.ts'

/**
 * 同步用哪一台服务器。选了哪一台记在 space.ts，请求怎么发在 sync/server.ts。
 * 地址里，空的就是这个网站自己的那一台，所有的函数都一样。
 */

/** 仅供输入提示，用户选择连接时才发送请求 */
export const sampleServer = 'https://sync.example.com'
/** 给人看的名字。端口要写出来 */
export const hostOf = (server: string): string => new URL(server || location.origin).host

export type ServerAddress = { server: string; trouble?: undefined } | { server?: undefined; trouble: AddressTrouble }
/** 读填的地址，不联网。和这个网站一样的就是默认的 */
export function readServer(text: string): ServerAddress {
  if (text.trim().replace(/\/$/, '').toLowerCase() === location.origin) return { server: '' }
  const { origin, trouble } = readAddress(text, isLoopback(location.hostname))
  if (trouble) return { trouble }
  return { server: origin === location.origin ? '' : origin }
}

export { builtInServer, hasOwnServer } from './space.ts'
export { type Checked, type CheckTrouble, checkServer, isChecked } from './sync/handshake.ts'

/** 最后一次同步最多等这么久。再久就当作连不上，由用户决定 */
const HAND_IN = 20_000
/** 没有交上去的先交给原来的那一台。交不完的留在本机，换回来登录以后接着交 */
async function handIn(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new ServerTrouble('timeout')), HAND_IN)
  })
  await Promise.race([syncNow(), late]).finally(() => clearTimeout(timer))
  const { trouble } = useSync.getState()
  if (trouble && isNetwork(trouble)) throw new ServerTrouble(trouble)
}
/**
 * Cookie 不分端口。新的服务器和用过的在同一台主机上时，先从那边退出，
 * 不然浏览器会把那边的登录一起带给新的。退不了就不换。left 是刚刚退出过的。
 */
async function clearSameHost(server: string, left: string | null): Promise<void> {
  if (!server) return
  const name = (one: string) => new URL(one || location.origin).hostname
  for (const other of usedServers(spaces())) {
    if (other === server || other === left || name(other) !== name(server)) continue
    try {
      await leaveSession({ anyone: true, at: other })
    } catch {
      throw new ServerTrouble('sameHost')
    }
  }
}

/**
 * 换成另一台。登录着的先交完、从原来的那一台退出，再重新打开页面；哪一步没有成，都还用原来的。
 * local 是原来的那一台连不上、用户说只在这台设备上断开：没有交的留着，那边的登录可能还在。
 */
export async function switchServer(server: string, { local = false } = {}): Promise<'done' | 'moving'> {
  if (server === serverHere()) return 'done'
  if (!isChecked(server)) throw new ServerTrouble('protocol')
  clearPendingNativeSession()
  await dataStore.confirmed()
  await pauseNativeSpace(SPACE)
  const signedIn = accountHere() !== null
  if (signedIn && !local) await handIn()
  if (signedIn) {
    stopSync()
    hangUp()
  }
  try {
    if (signedIn && !local) await leaveSession({ last: true })
    else await forgetSession(serverHere(), { space: SPACE })
    await clearSameHost(server, signedIn && !local ? serverHere() : null)
    // 交的时候又改了的，也存好再走
    await dataStore.confirmed()
    await changeSpace((s) => switchTo(s, server))
  } catch (error) {
    if (signedIn) {
      pickUp()
      startSync(refreshAccount)
    }
    throw error
  }
  report({ area: 'account', code: 'account.change', level: 'info' })
  if (signedIn) {
    // 回到设置的“账号”，接着登录新的。可能已经在 /settings，只换后面的 # 不会重新打开，所以要说明白
    history.replaceState(null, '', '/settings#account')
    location.reload()
    return 'moving'
  }
  useAccount.setState({ here: null, account: null, trouble: null, server })
  return 'done'
}
