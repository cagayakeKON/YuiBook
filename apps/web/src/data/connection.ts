import { type AddressTrouble, isLoopback, readAddress, SERVER_PATH, SYNC_PROTOCOL, serverInfo } from '@yuibook/shared'
import { report } from '../diagnostics.ts'
import { leaveSession, refreshAccount, useAccount } from './account.ts'
import { dataStore } from './index.ts'
import { accountHere, changeSpace, serverHere, spaces, switchTo, usedServers } from './space.ts'
import { startSync, stopSync, syncNow, useSync } from './sync/index.ts'
import { hangUp, isNetwork, pickUp, ServerTrouble } from './sync/server.ts'

/**
 * 同步用哪一台服务器。选了哪一台记在 space.ts，请求怎么发在 sync/server.ts。
 * 地址里，空的就是这个网站自己的那一台，所有的函数都一样。
 */

/** 打包时写明能连哪几台，和安全策略（CSP）里的是同一份，见 vite.config.ts。不在里面的，浏览器也不会放行 */
const listed = (): string[] =>
  String(import.meta.env?.YUIBOOK_SYNC_SERVERS ?? '')
    .split(' ')
    .filter(Boolean)
/** 填地址时的例子。写明了的，就用第一台 */
export const sampleServer = (): string => listed()[0] ?? 'https://sync.example.com'
/** 给人看的名字。端口要写出来 */
export const hostOf = (server: string): string => new URL(server || location.origin).host

export type ServerAddress = { server: string; trouble?: undefined } | { server?: undefined; trouble: AddressTrouble | 'blocked' }
/** 读填的地址，不联网。和这个网站一样的就是默认的 */
export function readServer(text: string): ServerAddress {
  if (text.trim().replace(/\/$/, '').toLowerCase() === location.origin) return { server: '' }
  const { origin, trouble } = readAddress(text, isLoopback(location.hostname))
  if (trouble) return { trouble }
  if (origin === location.origin) return { server: '' }
  return listed().includes(origin) ? { server: origin } : { trouble: 'blocked' }
}

/**
 * 为什么用不了：offline 这台设备没有网；unreachable 连不上，或者那边不让读；redirect 要跳去别处；foreign 不是 YuiBook；
 * version 版本合不上；address 它的正式地址是另一个；crossSite 两个网址不是同一个网站，浏览器不会带上登录；untrusted 那边没有写明信任这里。
 */
export type CheckTrouble = 'offline' | 'unreachable' | 'timeout' | 'redirect' | 'foreign' | 'version' | 'address' | 'crossSite' | 'untrusted'
/** url 是服务器自己说的正式地址 */
export type Checked = { trouble: null } | { trouble: CheckTrouble; url?: string }

const PATIENCE = 10_000
/** 试过以后这么久还算数 */
const FRESH = 60_000
let passed: { server: string; at: number } | null = null
/** 这一台刚刚试过，能用。回到默认的不用试：服务器停了也要能换回来 */
export const isChecked = (server: string): boolean => !server || (passed?.server === server && Date.now() - passed.at < FRESH)

/** 试一下，不带登录，也不说是谁。不改现在用的是哪一台。用 stop 停下的，返回的结果不要用 */
export async function checkServer(server: string, stop: AbortSignal): Promise<Checked> {
  const limit = AbortSignal.timeout(PATIENCE)
  const ask = async (path: string) => {
    const reply = await fetch(`${server}${path}`, { method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.any([stop, limit]) })
    return { reply, text: reply.type === 'opaqueredirect' ? '' : await reply.text() }
  }
  try {
    const { reply, text } = await ask(SERVER_PATH)
    // 这个网站自己的服务器可能还没有更新，没有这个接口。照以前的办法看它在不在
    if (!server && reply.status === 404 && isHealthy((await ask('/api/health')).text)) return { trouble: null }
    if (reply.type === 'opaqueredirect' || (reply.status >= 300 && reply.status < 400)) return { trouble: 'redirect' }
    const found = judge(server || location.origin, reply.ok ? parsed(text) : null)
    if (!found.trouble && !stop.aborted) passed = { server, at: Date.now() }
    return found
  } catch {
    // 换服务器时常见的几种原因都有自己的说法，画面上说明，不记成应用出错
    return { trouble: limit.aborted ? 'timeout' : navigator.onLine === false ? 'offline' : 'unreachable' }
  }
}
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
const isHealthy = (text: string) => (parsed(text) as { ok?: unknown } | null)?.ok === true
function judge(origin: string, said: unknown): Checked {
  if (!serverInfo.shape.app.safeParse((said as { app?: unknown } | null)?.app).success) return { trouble: 'foreign' }
  const info = serverInfo.safeParse(said)
  if (!info.success || !info.data.protocols.includes(SYNC_PROTOCOL)) return { trouble: 'version' }
  const { url, site, trusted } = info.data
  if (url !== origin) return { trouble: 'address', url }
  if (site === 'cross-site') return { trouble: 'crossSite' }
  return trusted ? { trouble: null } : { trouble: 'untrusted' }
}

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
  await dataStore.confirmed()
  const signedIn = accountHere() !== null
  if (signedIn && !local) await handIn()
  if (signedIn) {
    stopSync()
    hangUp()
  }
  try {
    if (signedIn && !local) await leaveSession({ last: true })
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
