import { net } from 'electron'
import { type Batches, createBatches, type Key } from './batches.ts'
import { clear, createStage, markCache, measure } from './cache.ts'
import type { FromWorker, ToWorker, WorkerCall, WorkerCalls } from './protocol.ts'
import { createTransfers, type Login, readSlice, type Transfers } from './transfers.ts'

/** 独立的后台进程：只做交给它的传输和 AI 批次。书库、用量和任务表都不归它管 */
const port = process.parentPort
const say = (message: FromWorker) => port.postMessage(message)
const waiting = new Map<number, (value: Key | Login | null) => void>()
let serial = 0
const ask = <T>(message: (id: number) => FromWorker) =>
  new Promise<T | null>((resolve) => {
    const id = ++serial
    waiting.set(id, resolve as (value: unknown) => void)
    say(message(id))
  })

let cache = ''
let transfers: Transfers
let batches: Batches
const stage = createStage(() => cache)
const send = (url: string, init: RequestInit) => net.fetch(url, init as Parameters<typeof net.fetch>[1])
let told = ''
let telling: NodeJS.Timeout | undefined
/** 任务栏和防休眠只要知道还有多少，不用每一片都说 */
function busy() {
  if (telling) return
  telling = setTimeout(() => {
    telling = undefined
    const [t, b] = [transfers.busy(), batches.busy()]
    const now = { transfers: t.length, batches: b.length, done: t.reduce((n, r) => n + r.doneBytes, 0), total: t.reduce((n, r) => n + r.totalBytes, 0) }
    const text = JSON.stringify(now)
    if (text !== told) say({ type: 'busy', busy: now })
    told = text
  }, 200)
}
const needed = () => new Set([...transfers.needed(), ...stage.parts()])

const calls: { [K in WorkerCall]: (input: Parameters<WorkerCalls[K]>[0] extends undefined ? never : NonNullable<Parameters<WorkerCalls[K]>[0]>) => ReturnType<WorkerCalls[K]> | Promise<ReturnType<WorkerCalls[K]>> } = {
  setup(input) {
    cache = input.cache
    markCache(cache)
    if (transfers) return
    transfers = createTransfers({
      root: input.root,
      cache: () => cache,
      send,
      login: (space, server) => ask<Login>((id) => ({ type: 'login', id, space, server })),
      tell(row, title) {
        say({ type: 'transfer', row, title })
        busy()
      },
    })
    batches = createBatches({
      root: input.root,
      send,
      key: (space, service) => ask<Key>((id) => ({ type: 'key', id, space, service })),
      staged: (space, handle) => stage.place(space, 'ai', '', handle),
      tell(row, title) {
        say({ type: 'ai', row, title })
        busy()
      },
    })
  },
  enter({ space }) {
    stage.reset()
    transfers.enter(space)
    batches.enter(space)
    busy()
  },
  hold({ on }) {
    transfers.hold(on)
    batches.hold(on)
  },
  async idle() {
    await Promise.all([transfers.idle(), batches.idle()])
  },
  wake() {
    transfers.wake()
    batches.wake()
  },
  pauseSpace({ space }) {
    for (const row of transfers.list(space, false)) if (['pending', 'running', 'waiting_network'].includes(row.status)) transfers.pause(space, row.jobId)
    for (const row of batches.list(space, false)) if (['pending', 'running', 'waiting_network', 'paused_timeout'].includes(row.status)) batches.pause(space, row.jobId)
  },
  cacheUse: () => measure(cache, needed()),
  cacheClear() {
    clear(cache, needed())
    return measure(cache, needed())
  },
  stageBegin: (input) => stage.begin(input),
  stageWrite: ({ space, session, bytes }) => stage.write(space, session, bytes),
  stageCommit: ({ space, session }) => stage.commit(space, session),
  stageAbort: ({ space, session }) => stage.abort(space, session),
  transferAdd: (input) => transfers.add(input),
  transferRead: ({ space, bookId, handle, offset, length }) => readSlice(transfers.fileFor(space, bookId, handle), offset, length),
  transferPause: ({ space, jobId }) => transfers.pause(space, jobId),
  transferResume: ({ space, jobId }) => transfers.resume(space, jobId),
  transferCancel: ({ space, jobId }) => transfers.cancel(space, jobId),
  transferStatus: ({ space, jobId, recoverDigest }) => transfers.status(space, jobId, recoverDigest),
  transferList: ({ space, unacked }) => transfers.list(space, unacked),
  transferAck: ({ space, jobId }) => transfers.ack(space, jobId),
  aiAdd: (input) => batches.add(input),
  aiPause: ({ space, jobId }) => batches.pause(space, jobId),
  aiResume: ({ space, jobId }) => batches.resume(space, jobId),
  aiCancel: ({ space, jobId }) => batches.cancel(space, jobId),
  aiStatus: ({ space, jobId }) => batches.status(space, jobId),
  aiList: ({ space, unacked }) => batches.list(space, unacked),
  aiAck: ({ space, jobId }) => batches.ack(space, jobId),
  aiResult: ({ space, jobId, itemId }) => batches.result(space, jobId, itemId),
  aiDrop: ({ space, jobId }) => batches.drop(space, jobId),
}

port.on('message', async ({ data }: { data: ToWorker }) => {
  if (data.type === 'secret') {
    waiting.get(data.id)?.(data.value)
    waiting.delete(data.id)
    return
  }
  try {
    say({ type: 'reply', id: data.id, ok: true, value: await (calls[data.name] as (input: unknown) => unknown)(data.input) })
  } catch (error) {
    const said = error instanceof Error ? error.message : ''
    const code = (error as NodeJS.ErrnoException | null)?.code
    say({ type: 'reply', id: data.id, ok: false, code: /^[a-z]+(?:\.[a-zA-Z]+)+$/.test(said) ? said : code === 'ENOSPC' ? 'storage.full' : 'desktop.failed' })
  }
})
