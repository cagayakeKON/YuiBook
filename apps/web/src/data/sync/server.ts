import { type DeviceKind, HEADERS, type Problem, problemReply } from '@yuibook/shared'
import type { z } from 'zod'
import { handleFailure } from '../../errors.ts'
import { accountHere } from '../space.ts'

export type NetworkTrouble = 'offline' | 'timeout' | 'proxy' | 'protocol'
export type Trouble = Problem | NetworkTrouble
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

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
interface How {
  anyone?: boolean
  patience?: number
}
/** 每次都说明这一页是哪个账号：另一个标签页换了账号时，服务器不会把别人的给这一页 */
async function reach<T>(method: Method, path: string, body: { type: string; data: string | Uint8Array<ArrayBuffer> } | null, read: (reply: Response) => Promise<T>, { anyone = false, patience = PATIENCE }: How): Promise<T> {
  const me = anyone ? null : accountHere()
  let reply: Response | undefined
  let said: unknown
  try {
    reply = await fetch(path, {
      method,
      headers: { [HEADERS.device]: device, ...(me && { [HEADERS.account]: me.id }), ...(body && { 'content-type': body.type }) },
      ...(body && { body: body.data }),
      signal: AbortSignal.timeout(patience),
    })
    if (reply.ok) return await read(reply)
    said = JSON.parse(await reply.text())
  } catch (error) {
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
