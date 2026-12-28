import type { UtilityProcess } from 'electron'
import type { Busy, FromWorker, ToWorker, WorkerCall, WorkerCalls } from '../worker/protocol.ts'
import type { Scope } from './scope.ts'
import type { Secrets } from './secrets.ts'
import type { DesktopAi, DesktopTransfer } from './shared.ts'

interface Deps {
  fork(): UtilityProcess
  root: string
  cache(): string
  secrets: Secrets
  onTransfer(row: DesktopTransfer, title: string): void
  onAi(row: DesktopAi, title: string): void
  onBusy(busy: Busy): void
  /** 后台进程停了又起来。已经确认的都在磁盘上，界面重新看一遍 */
  onRestart(): void
  failed(code: string): void
}
const IDLE: Busy = { transfers: 0, batches: 0, done: 0, total: 0 }
/** 一分钟里最多自动拉起这么多次 */
const RESTARTS = 5

/** 看着后台进程：把核对过的调用转过去，密钥和登录在它要用的那一刻才给，停了就再起一个 */
export function createJobs(deps: Deps) {
  let child: UtilityProcess | null = null
  let serial = 0
  let scope: Scope | null = null
  let held = false
  let closing = false
  let busy = IDLE
  const crashes: number[] = []
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  const post = (message: ToWorker) => child?.postMessage(message)

  function receive(message: FromWorker) {
    if (message.type === 'reply') {
      const one = waiting.get(message.id)
      waiting.delete(message.id)
      if (message.ok) one?.resolve(message.value)
      else one?.reject(new Error(message.code))
    } else if (message.type === 'key') {
      // 只给现在这一套。换了账号以后，旧的一套要不到
      const mine = scope?.space === message.space
      const key = mine ? attempt(() => deps.secrets.keys.read(message.space, message.service)) : null
      post({ type: 'secret', id: message.id, value: key && { value: key.value, revision: key.revision } })
    } else if (message.type === 'login') {
      const mine = scope?.space === message.space && scope.server === message.server && scope.account !== ''
      const login = mine ? deps.secrets.sessions.background(message.space, message.server) : null
      post({ type: 'secret', id: message.id, value: login && login.account === scope?.account ? { account: login.account, value: login.value, revision: login.revision } : null })
    } else if (message.type === 'transfer') deps.onTransfer(message.row, message.title)
    else if (message.type === 'ai') deps.onAi(message.row, message.title)
    else {
      busy = message.busy
      deps.onBusy(busy)
    }
  }
  function send<K extends WorkerCall>(name: K, input?: Parameters<WorkerCalls[K]>[0]): Promise<Awaited<ReturnType<WorkerCalls[K]>>> {
    return new Promise((resolve, reject) => {
      if (!child) return reject(new Error('desktop.worker'))
      const id = ++serial
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
      post({ type: 'call', id, name, input })
    })
  }
  function start() {
    closing = false
    const mine = deps.fork()
    child = mine
    mine.on('message', receive)
    mine.on('exit', () => {
      if (child !== mine) return
      child = null
      for (const one of waiting.values()) one.reject(new Error('desktop.worker'))
      waiting.clear()
      busy = IDLE
      deps.onBusy(busy)
      if (closing) return
      const now = Date.now()
      crashes.push(now)
      while ((crashes[0] ?? now) < now - 60_000) crashes.shift()
      deps.failed('desktop.worker')
      if (crashes.length > RESTARTS) return
      setTimeout(
        () => {
          if (closing || child) return
          start()
          deps.onRestart()
        },
        300 * 2 ** (crashes.length - 1),
      )
    })
    void setup().catch(() => deps.failed('desktop.worker'))
  }
  async function setup() {
    await send('setup', { root: deps.root, cache: deps.cache() })
    if (held) await send('hold', { on: true })
    if (scope) await send('enter', { space: scope.space })
  }

  return {
    start,
    call: send,
    busy: () => busy,
    active: () => busy.transfers + busy.batches > 0,
    /** 只有主窗口确认过现在是谁，才接着做这一套的 */
    async enter(next: Scope) {
      const moved = scope?.space !== next.space || scope.server !== next.server || scope.account !== next.account
      scope = next
      if (moved || !child) await send('enter', { space: next.space }).catch(() => undefined)
    },
    async hold(on: boolean) {
      held = on
      await send('hold', { on }).catch(() => undefined)
    },
    wake: () => send('wake').catch(() => undefined),
    cache: () => send('setup', { root: deps.root, cache: deps.cache() }),
    /** 停收，等在途的收完再关。等不到就关，发出去没有回答的已经记着了 */
    async stop(patience: number) {
      held = true
      if (child) {
        await send('hold', { on: true }).catch(() => undefined)
        await Promise.race([send('idle').catch(() => undefined), new Promise((resolve) => setTimeout(resolve, patience))])
      }
      closing = true
      child?.kill()
    },
    pid: () => child?.pid,
  }
}
export type Jobs = ReturnType<typeof createJobs>

function attempt<T>(run: () => T): T | null {
  try {
    return run()
  } catch {
    return null
  }
}
