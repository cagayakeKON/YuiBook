import { SERVER_PATH, SYNC_PROTOCOL, serverInfo } from '@yuibook/shared'
import { ServerTrouble } from './server.ts'

/**
 * 为什么用不了：offline 这台设备没有网；unreachable 连不上，或者那边不让读；redirect 要跳去别处；foreign 不是 YuiBook；
 * version 版本合不上；address 它的正式地址是另一个；untrusted 那边没有写明信任这里。
 */
export type CheckTrouble = 'offline' | 'unreachable' | 'timeout' | 'redirect' | 'foreign' | 'version' | 'address' | 'untrusted'
/** url 是服务器自己说的正式地址 */
export type Checked = { trouble: null } | { trouble: CheckTrouble; url?: string }

const PATIENCE = 10_000
/** 试过以后这么久还算数 */
const FRESH = 60_000
let passed: { server: string; at: number; sessionHeader: boolean } | null = null
/** 这一台刚刚试过，能用。回到默认的不用试：服务器停了也要能换回来 */
export const isChecked = (server: string): boolean => !server || (passed?.server === server && Date.now() - passed.at < FRESH)

/** 试一下，不带登录，也不说是谁。不改现在用的是哪一台。用 stop 停下的，返回的结果不要用 */
export async function checkServer(server: string, stop: AbortSignal): Promise<Checked> {
  if (passed?.server === server) passed = null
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
    const info = reply.ok ? parsed(text) : null
    const found = judge(server || location.origin, info)
    if (found.trouble) return found
    if (!stop.aborted) passed = { server, at: Date.now(), sessionHeader: found.sessionHeader }
    return { trouble: null }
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
function judge(origin: string, said: unknown): { trouble: null; sessionHeader: boolean } | { trouble: CheckTrouble; url?: string } {
  if (!serverInfo.shape.app.safeParse((said as { app?: unknown } | null)?.app).success) return { trouble: 'foreign' }
  const info = serverInfo.safeParse(said)
  if (!info.success || !info.data.protocols.includes(SYNC_PROTOCOL)) return { trouble: 'version' }
  const { url, trusted } = info.data
  if (url !== origin) return { trouble: 'address', url }
  return trusted ? { trouble: null, sessionHeader: info.data.sessionHeader === true } : { trouble: 'untrusted' }
}

/** 不给旧服务器的登录预检添加它不认识的头。重开网页以后，登录前重新确认地址与来源。 */
export async function offersSession(server: string): Promise<boolean> {
  if (!server.startsWith('https://')) return false
  if (!isChecked(server)) {
    const { trouble } = await checkServer(server, new AbortController().signal)
    if (trouble) throw new ServerTrouble(trouble === 'timeout' ? 'timeout' : trouble === 'offline' || trouble === 'unreachable' ? 'offline' : 'protocol')
  }
  return passed?.server === server && passed.sessionHeader
}
