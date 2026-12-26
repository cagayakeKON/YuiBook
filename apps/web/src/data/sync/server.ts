import { type DeviceKind, HEADERS, type Problem, problemReply } from '@yuibook/shared'
import type { z } from 'zod'
import { handleFailure } from '../../errors.ts'
import { accountHere, movedElsewhere, serverHere } from '../space.ts'
import { keepSession, SESSION_HEADER, sessionFor } from './session.ts'

export type NetworkTrouble = 'offline' | 'timeout' | 'proxy' | 'protocol'
/** moved：另一个标签页换了账号或服务器，这一页要重新打开。cookies：登录成了，浏览器却没有留下。sameHost：同一台主机上另一个端口的登录还没有退出 */
export type Trouble = Problem | NetworkTrouble | 'moved' | 'cookies' | 'sameHost'
export const isNetwork = (code: Trouble): code is NetworkTrouble => code === 'offline' || code === 'timeout' || code === 'proxy' || code === 'protocol'
function network(code: NetworkTrouble): ServerTrouble {
  const failure = new ServerTrouble(code)
  handleFailure(failure, { area: 'network', code, level: 'error', visible: true })
  return failure
}
export class ServerTrouble extends Error {
  readonly trouble: Trouble
  constructor(trouble: Trouble) {
    super(trouble)
    this.trouble = trouble
  }
}
export const troubleOf = (e: unknown): Trouble => (e instanceof ServerTrouble ? e.trouble : 'broken')

/** 服务端恢复备份后，各类数据分别重建自己的游标，只重试一次。 */
export async function withRestart(run: (again: boolean) => Promise<void>, reset: () => Promise<void>): Promise<void> {
  try {
    await run(false)
  } catch (error) {
    if (troubleOf(error) !== 'restart') throw error
    await reset()
    await run(true)
  }
}

let device: DeviceKind = 'other'
/** 打开应用时说一次这是什么设备 */
export const thisIs = (kind: DeviceKind): void => {
  device = kind
}

/** 等这么久还没有回答，就当作连不上 */
const PATIENCE = 20_000

/** 同步服务器上的地址。这个网站自己的用相对的路径，和以前一样 */
export const serverUrl = (path: string): string => `${serverHere()}${path}`
/** 别的网址上的：带上那边自己的登录；不跟着它跳去别处，不告诉它这里是哪一页，不留缓存 */
const AWAY = { mode: 'cors', credentials: 'include', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' } as const satisfies RequestInit

/** 正要换服务器或者账号：手上的请求都断开，新的也不发 */
let line = new AbortController()
export const hangUp = (): void => line.abort()
/** 没有换成，接着用原来的 */
export const pickUp = (): void => {
  line = new AbortController()
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
interface How {
  anyone?: boolean
  patience?: number
  /** 不问同步用的那一台，问写明的这一台。空的是这个网站自己的 */
  at?: string
  /** 断开以后还要说的最后一句：退出登录 */
  last?: boolean
  /** 登录时只用新凭证。随后先传 null 核对 Cookie，必要时再用本次登录签发的值验证 */
  session?: string | null
  offer?: (value: string) => void
}
/** 每次都说明这一页是哪个账号：另一个标签页换了账号时，服务器不会把别人的给这一页 */
async function reach<T>(method: Method, path: string, body: { type: string; data: string | Uint8Array<ArrayBuffer> } | null, read: (reply: Response) => Promise<T>, { anyone = false, patience = PATIENCE, at, last = false, session, offer }: How): Promise<T> {
  const me = anyone ? null : accountHere()
  const server = at ?? serverHere()
  const cut = last || at !== undefined ? null : line.signal
  // 发之前和拿到以后都看：这一页还算不算数。过时的结果不能存进来
  const current = () => {
    if (at === undefined && (cut?.aborted || movedElsewhere() || server !== serverHere())) throw new ServerTrouble('moved')
  }
  current()
  const ticket = server && session === undefined ? await sessionFor(server, anyone && method === 'POST' && path === '/api/auth/sign-out') : session
  const login = server && offer && method === 'POST' && (path === '/api/auth/sign-in/email' || path === '/api/links/use')
  const auth = server && (login ? 'request' : ticket)
  current()
  let reply: Response | undefined
  let said: unknown
  try {
    reply = await fetch(`${server}${path}`, {
      ...(server && AWAY),
      ...(ticket && server && { credentials: 'omit' as const }),
      method,
      headers: { [HEADERS.device]: device, ...(me && { [HEADERS.account]: me.id }), ...(body && { 'content-type': body.type }), ...(auth && { [SESSION_HEADER]: auth }) },
      ...(body && { body: body.data }),
      signal: AbortSignal.any([AbortSignal.timeout(patience), ...(cut ? [cut] : [])]),
    })
    if (reply.ok) {
      const found = await read(reply)
      current()
      const issued = reply.headers.get(SESSION_HEADER)
      if (issued && login) offer(issued)
      if (issued && server && ticket && me && path === '/api/auth/change-password') await keepSession(server, me.id, issued)
      return found
    }
    said = JSON.parse(await reply.text())
  } catch (error) {
    if (error instanceof ServerTrouble) throw error
    current()
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw network('timeout')
    if (error instanceof SyntaxError) throw network(reply?.ok ? 'protocol' : 'proxy')
    throw network('offline')
  }
  // 不是我们的服务器回答的，例如前面的 Caddy 说服务停了
  const why = problemReply.safeParse(said)
  if (why.success) throw new ServerTrouble(why.data.problem)
  throw network(reply.status >= 502 && reply.status <= 504 ? 'proxy' : 'protocol')
}
/** 问同步服务一件事。只有 data/ 能用它 */
export async function askServer<T extends z.ZodType | null>(schema: T, method: Method, path: string, body?: unknown, how: How = {}): Promise<T extends z.ZodType ? z.output<T> : null> {
  const found = await reach(method, path, body === undefined ? null : { type: 'application/json', data: JSON.stringify(body) }, async (reply) => JSON.parse((await reply.text()) || 'null') as unknown, how)
  if (!schema) return null as never
  const read = schema.safeParse(found)
  if (!read.success) throw network('protocol')
  return read.data as never
}
/** 传一段、取一段文件 */
export const sendBytes = (path: string, type: string, data: Uint8Array<ArrayBuffer>, patience: number): Promise<unknown> => reach('PUT', path, { type, data }, (reply) => reply.arrayBuffer(), { patience })
export const getBytes = (path: string, patience: number): Promise<Uint8Array<ArrayBuffer>> => reach('GET', path, null, async (reply) => new Uint8Array(await reply.arrayBuffer()), { patience })
