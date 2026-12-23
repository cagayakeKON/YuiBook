/** 后台线程那边：收到一句话，叫对应的函数，再把结果送回去 */
type Tools<T> = { [K in keyof T]: (...args: never[]) => Promise<unknown> }
interface Ask {
  id: number
  name: string
  args: unknown[]
}
type Reply = { id: number; ok: unknown } | { id: number; error: string }

export function serve<T extends Tools<T>>(tools: T): void {
  addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
    const run = tools[data.name as keyof T] as unknown as (...args: unknown[]) => Promise<unknown>
    const reply: Reply = await run(...data.args).then(
      (ok) => ({ id: data.id, ok }),
      (error) => ({ id: data.id, error: error instanceof Error ? ((error as { code?: string }).code ?? error.message) : String(error) }),
    )
    postMessage(reply)
  })
}
/** 画面这边：把后台线程当成普通的对象来用。用完要 close，把占的内存还回去 */
export function connect<T extends Tools<T>>(worker: Worker, names: readonly (keyof T & string)[], code: string): T & { close(): void } {
  const waiting = new Map<number, { done(value: unknown): void; fail(error: Error): void }>()
  let last = 0
  const failAll = (error: Error) => {
    for (const w of waiting.values()) w.fail(error)
    waiting.clear()
  }
  worker.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
    const w = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) w?.fail(new Error(data.error))
    else w?.done(data.ok)
  })
  worker.addEventListener('error', () => failAll(new Error(`${code}.worker`)))
  const ask =
    (name: string) =>
    (...args: unknown[]) =>
      new Promise((done, fail) => {
        const id = ++last
        waiting.set(id, { done, fail })
        worker.postMessage({ id, name, args } satisfies Ask)
      })
  return {
    ...(Object.fromEntries(names.map((name) => [name, ask(name)])) as unknown as T),
    close() {
      worker.terminate()
      failAll(new Error(`${code}.closed`))
    },
  }
}
