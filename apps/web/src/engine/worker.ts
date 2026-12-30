import { workerCodes } from '../diagnostics.ts'
import { handleFailure } from '../errors.ts'

type Tools<T> = { [K in keyof T]: (...args: never[]) => Promise<unknown> }
interface Ask {
  id: number
  name: string
  args: unknown[]
  /** 最后一个参数是报进度的函数。函数送不过去，由后台线程那边补上一个 */
  progress?: boolean
}
type Reply = { id: number; ok: unknown } | { id: number; error: string } | { id: number; progress: unknown }

/** 线程两边只传应用认得的错误码，绝不透传底层错误里的原文。 */
const KNOWN = new Set<string>(workerCodes)
function codeOf(error: unknown, fallback = 'worker.failed'): string {
  const code = error instanceof Error ? ((error as { code?: unknown }).code ?? error.message) : error
  if (code === 'import.closed' || code === 'align.closed') return 'worker.closed'
  return typeof code === 'string' && KNOWN.has(code) ? code : fallback
}
function failure(code: string) {
  const error = new Error(code)
  handleFailure(error, { area: 'worker', code, level: 'error', visible: true })
  return error
}

/** 后台线程那边：收到一句话，叫对应的函数，再把结果送回去 */
export function serve<T extends Tools<T>>(tools: T, fallback: 'worker.failed' | 'import.parse' = 'worker.failed'): void {
  addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
    const id = data?.id
    let result: unknown
    try {
      if (!Object.hasOwn(tools, data.name)) throw new Error('worker.failed')
      const run = tools[data.name as keyof T] as unknown as (...args: unknown[]) => Promise<unknown>
      const report = (progress: unknown) => postMessage({ id, progress } satisfies Reply)
      result = await run(...data.args, ...(data.progress ? [report] : []))
    } catch (error) {
      postMessage({ id, error: codeOf(error, fallback) } satisfies Reply)
      return
    }
    try {
      postMessage({ id, ok: result } satisfies Reply)
    } catch {
      postMessage({ id, error: 'worker.failed' } satisfies Reply)
    }
  })
}

/** 画面这边：把后台线程当成普通的对象来用。用完要 close，把占的内存还回去 */
export function connect<T extends Tools<T>>(source: Worker | (() => Worker), names: readonly (keyof T & string)[], transfer?: (name: string, args: unknown[]) => Transferable[]): T & { readonly closed: boolean; close(): void } {
  let worker: Worker
  try {
    worker = typeof source === 'function' ? source() : source
  } catch {
    throw failure('worker.failed')
  }
  const waiting = new Map<number, { done(value: unknown): void; fail(error: Error): void; report?: (progress: unknown) => void }>()
  let last = 0
  let closed = false
  const finish = (code?: string) => {
    if (closed) return
    closed = true
    worker.removeEventListener('message', receive)
    worker.removeEventListener('error', lost)
    worker.removeEventListener('messageerror', lost)
    worker.terminate()
    // 主动取消或换文件也要结束等待，但不产生一次故障记录。
    if (!code && !waiting.size) return
    const error = code ? failure(code) : new Error('worker.closed')
    for (const w of waiting.values()) w.fail(error)
    waiting.clear()
  }
  const lost = () => finish('worker.failed')
  const receive = ({ data }: MessageEvent<Reply>) => {
    if (!data || typeof data !== 'object' || !Number.isSafeInteger(data.id) || (!('ok' in data) && !('error' in data) && !('progress' in data))) return lost()
    const w = waiting.get(data.id)
    if (!w) return
    if ('progress' in data) return w.report?.(data.progress)
    if ('error' in data) {
      const code = codeOf(data.error)
      if (code === 'worker.closed') return finish(code)
      w.fail(failure(code))
    } else w.done(data.ok)
    waiting.delete(data.id)
  }
  worker.addEventListener('message', receive)
  worker.addEventListener('error', lost)
  worker.addEventListener('messageerror', lost)
  const ask =
    (name: string) =>
    (...all: unknown[]) =>
      new Promise((done, fail) => {
        // 关闭原因已在 finish 统一交给所有等待者，迟到的调用不再逐个记错。
        if (closed) return fail(new Error('worker.closed'))
        const id = ++last
        const tail = all.at(-1)
        const report = typeof tail === 'function' ? (tail as (progress: unknown) => void) : undefined
        const args = report ? all.slice(0, -1) : all
        waiting.set(id, { done, fail, ...(report && { report }) })
        try {
          worker.postMessage({ id, name, args, ...(report && { progress: true }) } satisfies Ask, transfer?.(name, args) ?? [])
        } catch {
          lost()
        }
      })
  return {
    ...(Object.fromEntries(names.map((name) => [name, ask(name)])) as unknown as T),
    get closed() {
      return closed
    },
    close: () => finish(),
  }
}
