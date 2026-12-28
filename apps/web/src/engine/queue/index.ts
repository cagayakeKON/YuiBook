import { createStore, type StoreApi } from 'zustand/vanilla'
import { type Job, type JobKind, type JobTable, jobTable, nameHere } from '../../data/index.ts'
import { diagnostics, report } from '../../diagnostics.ts'
import { background, handleFailure } from '../../errors.ts'
import { codeOf as serviceCode } from '../send.ts'
import { isShared, type Lane, nextJobs, type Shared } from './order.ts'

export * from './order.ts'

export type Preview = (update: Partial<Pick<Job, 'done' | 'total' | 'activity'>>) => void
export type Progress = Pick<Job, 'done' | 'total' | 'activity'> & { /** 这一份花了多少 */ cost?: number }
/** 正在做的一件事。一份一份做，每一份做完都要存好，这样随时可以停 */
export interface Runner {
  /** 做下一份，返回做到哪里了。都做完了就是 null */
  step(preview?: Preview): Promise<Progress | null>
  /** 交给下一页以前，等已经发出的请求存完，报上最后的进度和费用。 */
  close: (() => void) | (() => Promise<Progress | undefined>)
}
/** 一种任务怎么做，由各个功能自己登记。排队的人不知道里面是什么 */
export interface Kind {
  /** 花钱的和要用网络的，没做成会多试几次；花钱的做完了留在列表里，看得到花了多少 */
  lane: Lane
  /** 再试也一样的错，马上说没做成，不等 */
  hopeless?(code: string): boolean
  /** 前提已变时先暂停，重启、重连和手动继续也要检查。 */
  canRun?(job: Job): boolean
  /** 准备好从上次停下的地方接着做。没有东西要做就是 null */
  open(job: Job, running: () => boolean, manualResume?: boolean, preview?: Preview): Promise<Runner | null>
  /** 取消时还要做什么，返回撤销它的函数。不写就只是不做了 */
  cancel?(job: Job): () => void
}
export type NewJob = Pick<Job, 'id' | 'kind' | 'bookId' | 'done' | 'total' | 'alignAssist' | 'alignAudioId'>

export interface Queue {
  jobs: StoreApi<Record<string, Job>>
  register(kind: JobKind, how: Kind): void
  /** 读出上次没有做完的，接着做 */
  start(): Promise<void>
  /** 排上去。停下来时完成：做完了、没做成、暂停了，或者不做了 */
  add(job: NewJob, place?: 'first' | 'last'): Promise<void>
  pause(id: string): void
  /** 仅继续或重试指定任务。同一原因的批量恢复由 recovered 处理。 */
  resume(id: string): void
  first(id: string): void
  /** 不做了。做好的部分还在，返回的函数可以撤销 */
  cancel(id: string): () => void
  /** 从列表里去掉 */
  drop(id: string): void
  pauseAll(): void
  checkpoint(): Promise<void>
  releaseCheckpoint(): void
  updating(): boolean
  resumeAll(): void
  canResume(job: Job, reason?: Shared): boolean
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
  return serviceCode(error)
}

/** 告诉别的标签页 */
type News = { id: string; job: Job | null } | { id: string; part: Partial<Job> }

export function createQueue(table: JobTable, name: string, wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms))): Queue {
  const jobs = createStore<Record<string, Job>>(() => ({}))
  const kinds = new Map<JobKind, Kind>()
  const here = new Set<string>()
  let frozen = false
  let failedCheckpoint = false
  const manualResumes = new Set<string>()
  const elsewhere = new Set<string>()
  const waiters = new Map<string, (() => void)[]>()
  const writing = new Map<string, Promise<void>>()
  const operations = new Map<string, number>()
  let serial = 0
  const operation = (id: string) => {
    const n = operations.get(id) ?? ++serial
    operations.set(id, n)
    return n
  }
  const record = (id: string, code: string) => report({ area: 'jobs', level: 'info', code, operation: operation(id) })
  const paid = (j: Job) => kinds.get(j.kind)?.lane === 'paid'
  const others = new BroadcastChannel(name)
  // 测试时不要因为它一直不结束
  ;(others as { unref?(): void }).unref?.()

  const get = (id: string): Job | undefined => jobs.getState()[id]
  const all = () => Object.values(jobs.getState())
  const eligible = (job: Job) => kinds.get(job.kind)?.canRun?.(job) !== false
  // 手动暂停与服务故障各自继续。共享故障不能覆盖另一页已经撤销的运行许可。
  const canResume = (job: Job, reason?: Shared): boolean => {
    if (job.state !== 'paused' || job.error !== (reason ?? null) || !eligible(job)) return false
    if (!job.permit) return true
    try {
      const state = table.check(job.permit)
      return reason ? state === 'run' : state !== 'cancel'
    } catch {
      return false
    }
  }
  const settle = (id: string) => {
    if (here.has(id) || !atRest(get(id))) return
    for (const done of waiters.get(id) ?? []) done()
    waiters.delete(id)
  }
  const show = (id: string, job: Job | null) => {
    if (!job || atRest(job)) manualResumes.delete(id)
    jobs.setState((s) => {
      const { [id]: _old, ...rest } = s
      return job ? { ...rest, [id]: job } : rest
    }, true)
    settle(id)
  }
  const publish = (data: News, cause?: unknown) => {
    const old = get(data.id)
    if ('job' in data) show(data.id, data.job)
    else if (old) {
      const next = { ...old, ...data.part }
      diagnostics.relate(cause, next)
      show(data.id, next)
    }
    others.postMessage(data)
  }
  /** 即使别页的广播还没到，下一次请求前也要服从用户已经按下的暂停或取消。 */
  const allowed = (row: Job) => {
    if (!row.permit) return true
    let action: 'run' | 'pause' | 'cancel' = 'pause'
    try {
      action = table.check(row.permit)
    } catch (error) {
      handleFailure(error, { area: 'jobs', level: 'critical', code: 'storage.pause', operation: operation(row.id) })
    }
    if (action === 'run') return true
    show(row.id, action === 'cancel' ? null : { ...row, state: 'paused', error: null })
    return false
  }
  /** 重试只修复本机记录，是否重新发请求由用户另行决定。 */
  const failedWrite = (error: unknown, job: Job, stop: boolean, removed: boolean) => {
    if (frozen) failedCheckpoint = true
    const { id, permit } = job
    const current = get(id)
    if (removed ? !!current : !current || current.permit !== permit) return
    const code = paid(job) ? (stop ? 'storage.pause' : 'storage.paid') : 'storage.write'
    if (current && !atRest(current) && paid(job)) {
      publish({ id, part: { state: 'failed', error: code } })
      if (permit) {
        try {
          table.stop(permit, false)
        } catch {
          // 运行许可也写不了时，下面的提示保留到用户重试。
        }
      }
    }
    handleFailure(error, {
      area: 'jobs',
      code,
      level: paid(job) ? 'critical' : 'warning',
      operation: operation(id),
      retry: async () => {
        const latest = get(id)
        if (removed && !latest) {
          await table.remove(id)
          if (permit) table.stop(permit, false)
        } else if (latest && latest.permit === permit && atRest(latest)) {
          await table.put(latest)
          if (permit) table.stop(permit, false)
        }
      },
    })
  }
  /** 暂停、取消先同步撤销运行许可。进度只改这几项，不能盖掉另一页刚按的暂停。 */
  const save = (data: News, cause?: unknown): Promise<void> => {
    const { id } = data
    const old = get(id)
    const row = 'job' in data ? data.job : old && { ...old, ...data.part }
    const job = row ?? old
    if (!job) return Promise.resolve()
    const state = 'job' in data ? data.job?.state : data.part.state
    const stop = !row || (state === 'paused' && !row.error)
    const store = async () => {
      let markerError: Error | undefined
      try {
        if (paid(job) && row && (state === 'waiting' || (state === 'running' && !row.permit))) {
          const next = table.allow()
          if (next) {
            row.permit = next
            if ('part' in data) data.part.permit = next
          }
          if (old?.permit && old.permit !== next) table.stop(old.permit, false)
        }
        if (job.permit && (stop || state === 'done' || state === 'failed')) table.stop(job.permit, !row)
      } catch (error) {
        markerError = error instanceof Error ? error : new Error('storage.paid')
      }
      publish(data, cause)
      // 运行许可写不了就不能开始。停止时仍先落任务表，防止重开后继续扣费。
      if (markerError && !atRest(row ?? undefined)) throw markerError
      if (!row) {
        await table.remove(id)
        if (job.permit && !markerError) table.stop(job.permit, false)
      } else if ('job' in data || old?.error === 'storage.paid') await table.put(row)
      else await table.change(id, data.part)
      if (markerError) throw markerError
    }
    const work = store()
      .catch((error) => failedWrite(error, job, stop, !row))
      .finally(() => {
        if (writing.get(id) === work) writing.delete(id)
      })
    writing.set(id, work)
    return work
  }
  const write = (id: string, job: Job | null) => save({ id, job })
  const change = (id: string, part: Partial<Job>, cause?: unknown) => save({ id, part }, cause)

  const lockOf = (job: Job) => (kinds.get(job.kind)?.lane === 'paid' ? `${name}.paid` : `${name}.${job.id}`)
  /** 别的标签页在做。等它做完或者关掉了，再看要不要接过来 */
  const watch = (job: Job) => {
    if (elsewhere.has(job.id) || here.has(job.id) || !navigator.locks) return
    elsewhere.add(job.id)
    void navigator.locks
      .request(lockOf(job), async () => {
        elsewhere.delete(job.id)
      })
      .then(pump, () => {
        // 未取得锁时不能修改另一页的运行许可。
        elsewhere.delete(job.id)
        const local = get(job.id)
        if (local && !atRest(local)) show(job.id, { ...local, state: 'failed', error: 'unknown' })
      })
  }
  others.addEventListener('message', ({ data }: MessageEvent<News>) => {
    const { id } = data
    const old = get(id)
    if ('job' in data) show(id, data.job)
    else if (old) show(id, { ...old, ...data.part })
    const job = get(id)
    if (job && !atRest(job) && !eligible(job)) pause(id)
    else if (job?.state === 'running' && kinds.has(job.kind)) watch(job)
  })

  async function work(id: string, kind: Kind): Promise<void> {
    let runner: Runner | null = null
    let tries = 0
    const going = () => {
      const job = get(id)
      return !frozen && job?.state === 'running' && allowed(job)
    }
    const progress = ({ cost, ...step }: Progress) => change(id, { ...step, cost: (get(id)?.cost ?? 0) + (cost ?? 0) })
    if (kind.lane === 'paid') await writing.get(id)
    const ready = get(id)
    if (frozen || !ready || atRest(ready) || !allowed(ready)) return
    if (!eligible(ready)) return pause(id)
    await change(id, { state: 'running', error: null, activity: { stage: 'checking', alignment: ready.activity?.alignment } })
    let closed = false
    // open 也可能要等整批后台请求。只广播变化的字段，暂停和取消后不接受迟到的预览。
    const preview: Preview = (part) => {
      const current = get(id)
      if (closed || !current || !going()) return
      const countsChanged = (part.done !== undefined && current.done !== part.done) || (part.total !== undefined && current.total !== part.total)
      if (!countsChanged && (!part.activity || JSON.stringify(current.activity) === JSON.stringify(part.activity))) return
      if (countsChanged || part.activity?.units?.done !== current.activity?.units?.done) void change(id, part)
      else publish({ id, part })
    }
    try {
      while (going()) {
        try {
          const job = get(id)
          if (!job) return
          runner ??= await kind.open(job, going, manualResumes.delete(id), preview)
          if (!going()) return
          const step = await runner?.step(preview)
          tries = 0
          if (!step) break
          await progress(step)
        } catch (error) {
          const code = codeOf(error)
          if (frozen && kind.lane === 'paid' && code !== 'stopped' && get(id)?.state === 'running') {
            failedCheckpoint = true
            return change(id, { state: 'failed', error: code }, error)
          }
          // 刚好在这时暂停或取消了，就不用再说出错
          if (!going()) return
          const localFailure = code === 'space' || code === 'storage' || code.startsWith('storage.') || code === 'ai.response' || code === 'jobs.uncertain'
          const pause = kind.lane !== 'local' && !localFailure && !isShared(code) && !kind.hopeless?.(code) ? WAITS[tries++] : undefined
          if (pause === undefined) return change(id, { state: isShared(code) ? 'paused' : 'failed', error: code, activity: get(id)?.activity }, error)
          const previous = get(id)?.activity
          preview({ activity: { ...previous, stage: 'retry', retryAt: Date.now() + pause } })
          await wait(pause)
          preview({ activity: previous ?? { stage: 'checking' } })
        }
      }
    } finally {
      closed = true
      const last = await runner?.close()
      if (last) await progress(last)
    }
    // 等最后一批在途请求与本机写入都收完，才显示完成或从列表移除。
    if (going()) await (kind.lane === 'paid' ? change(id, { state: 'done', activity: undefined, done: get(id)?.total ?? 0 }) : write(id, null))
  }
  async function perform(job: Job, kind: Kind): Promise<void> {
    const { id } = job
    here.add(id)
    let mine = true
    try {
      if (!navigator.locks) await work(id, kind)
      else
        mine = await navigator.locks.request(lockOf(job), { ifAvailable: true }, async (lock) => {
          if (lock) await work(id, kind)
          return lock !== null
        })
    } catch (error) {
      if (!atRest(get(id))) await change(id, { state: 'failed', error: codeOf(error) }, error)
      else handleFailure(error, { level: 'warning', area: 'jobs', code: 'task.failed', visible: true, operation: operation(id) })
    } finally {
      here.delete(id)
      if (!mine) watch(job)
      settle(id)
      if (!get(id)) operations.delete(id)
      pump()
    }
  }
  function pump(): void {
    if (frozen) return
    for (const job of all()) if (!atRest(job) && !eligible(job)) pause(job.id)
    for (const id of nextJobs(all(), { lane: (k) => kinds.get(k)?.lane, here, elsewhere })) {
      const job = get(id)
      const kind = job && kinds.get(job.kind)
      if (kind) void perform(job, kind)
    }
  }
  const again = (list: readonly Job[], manual = false) => {
    for (const j of list) {
      if (!eligible(j)) continue
      if (manual) manualResumes.add(j.id)
      record(j.id, 'task.resume')
      void change(j.id, { state: 'waiting', error: null })
    }
    pump()
  }
  const pause = (id: string) => {
    record(id, 'task.pause')
    void change(id, { state: 'paused', error: null, activity: get(id)?.activity })
  }
  const place = (at: 'first' | 'last') => (at === 'first' ? Math.min(0, ...all().map((j) => j.order)) - 1 : Math.max(0, ...all().map((j) => j.order)) + 1)

  return {
    jobs,
    updating: () => frozen,
    // 保持原有运行许可。让每个 runner 在已有分片边界 close，手动暂停不参与恢复。
    async checkpoint() {
      frozen = true
      failedCheckpoint = false
      while (frozen && (here.size || writing.size)) {
        if (writing.size) await Promise.all(writing.values())
        else await new Promise((resolve) => setTimeout(resolve, 40))
      }
      if (!frozen || failedCheckpoint || all().some((j) => j.error?.startsWith('storage.'))) throw new Error('storage.unsaved')
    },
    releaseCheckpoint() {
      frozen = false
      pump()
    },
    register(kind, how) {
      kinds.set(kind, how)
      pump()
    },
    async start() {
      const rows = await table.all().catch((cause: unknown) => {
        throw new Error('storage.queue', { cause })
      })
      for (const row of rows) {
        // 这时已经加进来的，以新的为准
        if (get(row.id)) continue
        if ((!atRest(row) || isShared(row.error)) && !allowed(row)) continue
        if (row.state === 'done') void background(() => table.remove(row.id), { area: 'jobs', level: 'warning', code: 'storage.cleanup', recovering: true })
        // 自己暂停的不动。没有网、没有额度的再试一次；不花钱的没做成也再试一次
        else show(row.id, isShared(row.error) || (row.state === 'failed' && (kinds.get(row.kind)?.lane ?? 'paid') !== 'paid') ? { ...row, state: 'waiting', error: null } : row)
      }
      globalThis.addEventListener?.('online', () => again(all().filter((j) => canResume(j, 'offline'))))
      pump()
    },
    add(job, at = 'last') {
      record(job.id, 'task.add')
      const old = get(job.id)
      // 看过“可能已经计费”的提示，又重新确认了费用，就是同意再发
      if (old?.error === 'jobs.uncertain') manualResumes.add(job.id)
      if (!old || atRest(old)) write(job.id, { cost: 0, ...old, ...job, activity: undefined, state: 'waiting', error: null, order: place(at) })
      const rest = new Promise<void>((done) => waiters.set(job.id, [...(waiters.get(job.id) ?? []), done]))
      pump()
      return rest
    },
    pause,
    resume(id) {
      const job = get(id)
      if (job && (job.state === 'failed' || canResume(job, isShared(job.error) ? job.error : undefined))) again([job], true)
    },
    first(id) {
      change(id, { order: place('first') })
      pump()
    },
    cancel(id) {
      const old = get(id)
      if (!old) return () => undefined
      record(id, 'task.cancel')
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
      for (const j of all()) if (j.state === 'running' || j.state === 'waiting') pause(j.id)
    },
    canResume,
    resumeAll: () =>
      again(
        all().filter((j) => canResume(j)),
        true,
      ),
    recovered: (reason) => again(all().filter((j) => canResume(j, reason))),
  }
}
export const queue: Queue = createQueue(jobTable, nameHere('yuibook.jobs'))
