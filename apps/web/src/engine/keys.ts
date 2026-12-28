import { createStore, type StoreApi } from 'zustand/vanilla'
import { nameHere, SPACE } from '../data/space.ts'
import { attempt, fallback } from '../errors.ts'
import { desktopVault } from '../platform/desktop/vault.ts'
import { hasNativeVault, isDesktop, mirrorNativeSecret, removeNativeSecret } from '../platform/index.ts'
import { createVault, type Vault } from '../platform/web/vault.ts'

export type Service = 'openrouter' | 'deepgram'
/** 为什么连不上：密钥不对、没有网、对方太忙、这台设备存不了 */
export type KeyProblem = 'unknown' | 'offline' | 'busy' | 'storage'
export interface Usage {
  used: number
  /** 没有设上限是 null */
  limit: number | null
  /** 对方记的这个月的用量。不告诉的是 null */
  month?: number | null
}
/** 画面上能知道的只有这些，拿不到密钥 */
export interface Connection {
  state: 'loading' | 'none' | 'on'
  /** 已读出本机记录，但尚未得到本轮服务验证结果。 */
  pending?: boolean
  tail: string
  usage: Usage | null
  /** 连着，但是这次没有查到，或者密钥已经失效 */
  problem: KeyProblem | null
}
export type Checked = { problem: KeyProblem } | { usage: Usage | null }
export interface Keyed {
  connection: StoreApi<Connection>
  /** 先问对方认不认识，认识才存。返回为什么没连上 */
  connect(secret: string, intent?: { signal: AbortSignal; saving(): void }): Promise<KeyProblem | null>
  /** 从这台设备上删掉。返回的函数可以撤销 */
  disconnect(): Promise<() => Promise<void>>
  /** 刚打开应用时：只看这台设备上存了没有，不问对方 */
  look(): Promise<void>
  /** 重新看一遍用了多少、密钥还在不在 */
  refresh(visit?: 'initial' | 'keys'): Promise<void>
  /** 发请求时才取，不要存起来，也不要写进错误信息 */
  secret(): Promise<string | null>
}

export function keyStatus(connection: Connection): 'storage' | 'checking' | 'none' | 'replace' | 'pending' | 'ready' {
  if (connection.problem === 'storage') return 'storage'
  if (connection.state === 'loading') return 'checking'
  if (connection.state !== 'on') return 'none'
  if (connection.problem === 'unknown') return 'replace'
  return connection.pending || connection.problem ? 'pending' : 'ready'
}

const NONE: Connection = { state: 'none', tail: '', usage: null, problem: null }
export function keyed(service: Service, check: (secret: string) => Promise<Checked>, vault: Vault = shared): Keyed {
  const connection = createStore<Connection>(() => ({ ...NONE, state: 'loading' }))
  /** 问到一半又换了一把，前面那次的回答不要 */
  let turn = 0
  let blocked = false
  const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(nameHere(`yuibook.keys.${service}`))
  // 测试时不要因为它一直不结束
  ;(others as { unref?(): void } | null)?.unref?.()
  const tell = () => others?.postMessage('changed')
  const keyFailure = { area: 'settings', level: 'warning', code: 'keys.failed', visible: true } as const
  const stored = () => fallback(async () => (await vault.tails())[service], null, keyFailure)
  const read = () => fallback(() => vault.read(service), null, keyFailure)
  const verify = async () => {
    const mine = ++turn
    const tail = await stored()
    if (mine !== turn) return
    if (tail === null || blocked) return connection.setState({ state: connection.getState().state === 'on' ? 'on' : 'none', problem: 'storage' })
    if (tail === undefined) return connection.setState(NONE, true)
    const old = connection.getState()
    connection.setState({ state: 'on', tail, pending: true, ...(old.tail === tail ? {} : { usage: null, problem: null }) })
    const secret = await read()
    const found: Checked = secret ? await check(secret) : { problem: 'storage' }
    if (mine === turn) connection.setState({ pending: false, ...('problem' in found ? { problem: found.problem } : { usage: found.usage, problem: null }) })
  }
  // 首次打开手机设置才验证本机读出的密钥。切到密钥页时可共用仍在途的验证。
  let checking: { turn: number; promise: Promise<void> } | undefined
  const refresh = (visit?: 'initial' | 'keys') => {
    if (visit && checking?.turn === turn) return checking.promise
    const state = connection.getState()
    if (visit === 'initial' && state.state !== 'loading' && !state.pending) return Promise.resolve()
    const promise = verify().finally(() => {
      if (checking?.promise === promise) checking = undefined
    })
    checking = { turn, promise }
    return promise
  }
  others?.addEventListener('message', () => void refresh())
  return {
    connection,
    refresh,
    async look() {
      const mine = turn
      const tail = await stored()
      if (mine === turn && connection.getState().state === 'loading') connection.setState(tail === null ? { ...NONE, problem: 'storage' } : tail === undefined ? NONE : { state: 'on', tail, pending: true })
    },
    async connect(typed, intent) {
      const mine = ++turn
      const secret = typed.trim()
      // 带中文或空格的一定不是密钥，也放不进请求里
      if (!/^[\x21-\x7e]+$/.test(secret)) return 'unknown'
      const found = await check(secret)
      if (intent?.signal.aborted || mine !== turn) return 'busy'
      if ('problem' in found) return found.problem
      // 从此处起不能撤销 IndexedDB 提交。先收起取消入口，再写入。
      intent?.saving()
      if (!(await attempt(() => vault.save(service, secret), keyFailure)).ok) return 'storage'
      if (mine === turn) {
        blocked = false
        connection.setState({ state: 'on', tail: secret.slice(-4), usage: found.usage, problem: null }, true)
        tell()
      }
      return null
    },
    async disconnect() {
      turn++
      blocked = true
      const back = await vault.remove(service).catch((e) => {
        connection.setState({ problem: 'storage' })
        throw e
      })
      blocked = false
      connection.setState(NONE, true)
      tell()
      return async () => {
        await back()
        tell()
        await refresh()
      }
    },
    secret: async () => (blocked ? null : read()),
  }
}
// 桌面版只由主进程加密保存，浏览器里不另存一份
const shared = isDesktop()
  ? desktopVault(SPACE)
  : createVault(nameHere('yuibook-vault'), {
      keepTail: true,
      mirror: {
        save: (service, secret) => (hasNativeVault() ? mirrorNativeSecret(SPACE, service, secret) : Promise.resolve()),
        remove: (service) => (hasNativeVault() ? removeNativeSecret(SPACE, service) : Promise.resolve()),
      },
    })

/** 问一句，只看认不认识这把密钥。不带来源，也不带 cookie */
export async function knock(url: string, init: RequestInit = {}): Promise<Response | KeyProblem> {
  try {
    const r = await fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout(20_000) })
    if (r.status === 401 || r.status === 403) return 'unknown'
    return r.status === 429 || r.status >= 500 ? 'busy' : r
  } catch {
    return 'offline'
  }
}
