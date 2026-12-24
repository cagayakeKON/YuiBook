import { createStore, type StoreApi } from 'zustand/vanilla'
import { type Job, type JobKind, type JobTable, jobTable, nameHere } from '../../data/index.ts'
import { isShared, type Lane, nextJobs, type Shared } from './order.ts'

export * from './order.ts'

export type Progress = Pick<Job, 'done' | 'total'> & { /** 这一份花了多少 */ cost?: number }
/** 正在做的一件事。一份一份做，每一份做完都要存好，这样随时可以停 */
export interface Runner {
  /** 做下一份，返回做到哪里了。都做完了就是 null */
  step(): Promise<Progress | null>
  close(): void
}
/** 一种任务怎么做，由各个功能自己登记。排队的人不知道里面是什么 */
export interface Kind {
  /** 花钱的和要用网络的，没做成会多试几次；花钱的做完了留在列表里，看得到花了多少 */
  lane: Lane
  /** 再试也一样的错，马上说没做成，不等 */
  hopeless?(code: string): boolean
  /** 准备好从上次停下的地方接着做。没有东西要做就是 null */
  open(job: Job): Promise<Runner | null>
  /** 取消时还要做什么，返回撤销它的函数。不写就只是不做了 */
  cancel?(job: Job): () => void
}
export type NewJob = Pick<Job, 'id' | 'kind' | 'bookId' | 'done' | 'total'>

export interface Queue {
  jobs: StoreApi<Record<string, Job>>
  register(kind: JobKind, how: Kind): void
  /** 读出上次没有做完的，接着做 */
  start(): Promise<void>
  /** 排上去。停下来时完成：做完了、没做成、暂停了，或者不做了 */
  add(job: NewJob, place?: 'first' | 'last'): Promise<void>
  pause(id: string): void
  /** 接着做，也用来重试。因为同一个原因停下的一起继续 */
  resume(id: string): void
  first(id: string): void
  /** 不做了。做好的部分还在，返回的函数可以撤销 */
  cancel(id: string): () => void
  /** 从列表里去掉 */
  drop(id: string): void
  pauseAll(): void
  resumeAll(): void
  /** 这个原因没有了，因为它停下的都继续 */
  recovered(reason: Shared): void
}

/** 要用网络的试三次，每次多等一会儿。都在本机做的，再试也一样 */
const WAITS = [1000, 4000]
const atRest = (job: Job | undefined) => !job || job.state === 'paused' || job.state === 'failed' || job.state === 'done'
/** 只留代码。原来的错误信息里可能有地址和内容，不存 */
function codeOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown'
  const inner = (error as { inner?: Error }).inner
  if (error.name === 'QuotaExceededError' || inner?.name === 'QuotaExceededError') return 'space'
  return /^[a-z]+(\.[a-z]+)?$/i.test(error.message) ? error.message : 'unknown'
}

/** 告诉别的标签页 */
type News = { id: string; job: Job | null } | { id: string; part: Partial<Job> }

export function createQueue(table: JobTable, name: string, wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Queue {
  const jobs = createStore<Record<string, Job>>(() => ({}))
  const kinds = new Map<JobKind, Kind>()
  const here = new Set<string>()
  const elsewhere = new Set<string>()
  const waiters = new Map<string, (() => void)[]>()
  const others = new BroadcastChannel(name)
  // 测试时不要因为它一直不结束
  ;(others as { unref?(): void }).unref?.()

  const get = (id: string): Job | undefined => jobs.getState()[id]
  const all = () => Object.values(jobs.getState())
  const settle = (id: string) => {
    if (here.has(id) || !atRest(get(id))) return
    for (const done of waiters.get(id) ?? []) done()
    waiters.delete(id)
  }
  const show = (id: string, job: Job | null) => {
    jobs.setState((s) => {
      const { [id]: _old, ...rest } = s
      return job ? { ...rest, [id]: job } : rest
    }, true)
    settle(id)
  }
  /** 存不下也不要紧，做出来的东西在别处，下次打开会重新算 */
  const write = (id: string, job: Job | null) => {
    show(id, job)
    others.postMessage({ id, job } satisfies News)
    void (job ? table.put(job) : table.remove(id)).catch(() => undefined)
  }
  /** 只说变了什么。整条一起写的话，这边的进度会盖掉那边刚按的暂停 */
  const change = (id: string, part: Partial<Job>) => {
    const old = get(id)
    if (!old) return
    show(id, { ...old, ...part })
    others.postMessage({ id, part } satisfies News)
    void table.change(id, part).catch(() => undefined)
  }

  const lockOf = (job: Job) => (kinds.get(job.kind)?.lane === 'paid' ? `${name}.paid` : `${name}.${job.id}`)
  /** 别的标签页在做。等它做完或者关掉了，再看要不要接过来 */
  const watch = (job: Job) => {
    if (elsewhere.has(job.id) || here.has(job.id) || !navigator.locks) return
    elsewhere.add(job.id)
    void navigator.locks
      .request(lockOf(job), async () => {
        elsewhere.delete(job.id)
      })
      .then(pump)
  }
  others.addEventListener('message', ({ data }: MessageEvent<News>) => {
    const { id } = data
    const old = get(id)
    if ('job' in data) show(id, data.job)
    else if (old) show(id, { ...old, ...data.part })
    const job = get(id)
    if (job?.state === 'running' && kinds.has(job.kind)) watch(job)
  })

  async function work(id: string, kind: Kind): Promise<void> {
    let runner: Runner | null = null
    let tries = 0
    const going = () => get(id)?.state === 'running'
    change(id, { state: 'running', error: null })
    try {
      while (going()) {
        try {
          const job = get(id)
          if (!job) return
          runner ??= await kind.open(job)
          if (!going()) return
          const step = await runner?.step()
          tries = 0
          if (!step) {
            // 不花钱的做完就不列了，结果在书架上看得到
            if (going()) kind.lane === 'paid' ? change(id, { state: 'done', done: get(id)?.total ?? 0 }) : write(id, null)
            return
          }
          change(id, { done: step.done, total: step.total, cost: (get(id)?.cost ?? 0) + (step.cost ?? 0) })
        } catch (error) {
          const code = codeOf(error)
          // 刚好在这时暂停或取消了，就不用再说出错
          if (!going()) return
          const pause = kind.lane !== 'local' && !isShared(code) && !kind.hopeless?.(code) ? WAITS[tries++] : undefined
          if (pause === undefined) return change(id, { state: isShared(code) ? 'paused' : 'failed', error: code })
          await wait(pause)
        }
      }
    } finally {
      runner?.close()
    }
  }
  async function perform(job: Job, kind: Kind): Promise<void> {
    const { id } = job
    here.add(id)
    const mine = navigator.locks
      ? await navigator.locks.request(lockOf(job), { ifAvailable: true }, async (lock) => {
          if (lock) await work(id, kind)
          return lock !== null
        })
      : await work(id, kind).then(() => true)
    here.delete(id)
    if (!mine) watch(job)
    settle(id)
    pump()
  }
  function pump(): void {
    for (const id of nextJobs(all(), { lane: (k) => kinds.get(k)?.lane, here, elsewhere })) {
      const job = get(id)
      const kind = job && kinds.get(job.kind)
      if (kind) void perform(job, kind)
    }
  }
  const again = (list: readonly Job[]) => {
    for (const j of list) change(j.id, { state: 'waiting', error: null })
    pump()
  }
  const place = (at: 'first' | 'last') => (at === 'first' ? Math.min(0, ...all().map((j) => j.order)) - 1 : Math.max(0, ...all().map((j) => j.order)) + 1)

  return {
    jobs,
    register(kind, how) {
      kinds.set(kind, how)
      pump()
    },
    async start() {
      const rows = await table.all().catch(() => [])
      for (const row of rows) {
        // 这时已经加进来的，以新的为准
        if (get(row.id)) continue
        if (row.state === 'done') void table.remove(row.id).catch(() => undefined)
        // 自己暂停的不动。没有网、没有额度的再试一次；不花钱的没做成也再试一次
        else show(row.id, isShared(row.error) || (row.state === 'failed' && (kinds.get(row.kind)?.lane ?? 'paid') !== 'paid') ? { ...row, state: 'waiting', error: null } : row)
      }
      globalThis.addEventListener?.('online', () => again(all().filter((j) => j.error === 'offline')))
      pump()
    },
    add(job, at = 'last') {
      const old = get(job.id)
      if (!old || atRest(old)) write(job.id, { cost: 0, ...old, ...job, state: 'waiting', error: null, order: place(at) })
      const rest = new Promise<void>((done) => waiters.set(job.id, [...(waiters.get(job.id) ?? []), done]))
      pump()
      return rest
    },
    pause: (id) => change(id, { state: 'paused', error: null }),
    resume(id) {
      const job = get(id)
      if (job) again(isShared(job.error) ? all().filter((j) => j.error === job.error) : [job])
    },
    first(id) {
      change(id, { order: place('first') })
      pump()
    },
    cancel(id) {
      const old = get(id)
      if (!old) return () => undefined
      const undo = kinds.get(old.kind)?.cancel?.(old)
      write(id, null)
      return () => {
        if (undo) return undo()
        write(id, old.state === 'running' ? { ...old, state: 'waiting' } : old)
        pump()
      }
    },
    drop(id) {
      if (get(id)) write(id, null)
    },
    pauseAll() {
      for (const j of all()) if (j.state === 'running' || j.state === 'waiting') change(j.id, { state: 'paused', error: null })
    },
    resumeAll: () => again(all().filter((j) => j.state === 'paused')),
    recovered: (reason) => again(all().filter((j) => j.error === reason)),
  }
}
export const queue: Queue = createQueue(jobTable, nameHere('yuibook.jobs'))
