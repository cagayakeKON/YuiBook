import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createJobTable, type Job, type JobTable } from '../../data/jobs/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { openrouter } from '../openrouter/index.ts'
import { createQueue, type Kind, type Lane, measuredPercent, type NewJob, nextJobs, type Queue, queue, type Runner, summary } from './index.ts'
import { watchServices } from './recover.ts'

const job = (id: string, more: Partial<Job> = {}): Job => ({ id, kind: 'import', bookId: id, state: 'waiting', done: 0, total: 3, cost: 0, error: null, order: 0, ...more })

describe('下一个做哪个', () => {
  const now = { lane: (k: string): Lane | undefined => (k === 'align' ? 'paid' : 'local'), here: new Set<string>(), elsewhere: new Set<string>() }
  test('花钱的一次一件，不花钱的同时两件，小的先做', () => {
    const list = [job('a', { order: 3 }), job('b', { order: 1 }), job('c', { order: 2 }), job('x', { kind: 'align', order: 2 }), job('y', { kind: 'align', order: 1 })]
    expect(nextJobs(list, now)).toEqual(['b', 'y', 'c'])
    expect(nextJobs(list, { ...now, here: new Set(['b', 'y']) })).toEqual(['c'])
    expect(nextJobs(list, { ...now, here: new Set(['b', 'c', 'y']) })).toEqual([])
  })
  test('上传、下载另排一队：同时两件，不耽误导入和花钱的', () => {
    const lanes = { ...now, lane: (k: string): Lane | undefined => (k === 'align' ? 'paid' : k === 'import' ? 'local' : 'net') }
    const list = [job('u', { kind: 'upload', order: 1 }), job('v', { kind: 'upload', order: 2 }), job('w', { kind: 'download', order: 3 }), job('a', { order: 4 }), job('x', { kind: 'align', order: 5 })]
    expect(nextJobs(list, lanes)).toEqual(['u', 'v', 'a', 'x'])
    // 用户点的下载排在最前面
    expect(nextJobs([...list, job('d', { kind: 'download', order: -1 })], lanes)).toEqual(['d', 'u', 'a', 'x'])
  })
  test('停着的、别的标签页在做的、还不会做的都不动；做到一半关掉的接着做', () => {
    const list = [job('a', { state: 'paused' }), job('b', { state: 'failed' }), job('c', { state: 'running' }), job('d'), job('e', { kind: 'align' })]
    expect(nextJobs(list, { ...now, lane: (k) => (k === 'align' ? undefined : 'local'), elsewhere: new Set(['d']) })).toEqual(['c'])
  })
  test('没有做完以前不写 100%', () => {
    const speech = job('a', { state: 'running', kind: 'speech', done: 1 })
    expect(measuredPercent(speech)).toBe(33)
    expect(measuredPercent({ ...speech, done: 3 })).toBeNull()
    expect(measuredPercent({ ...speech, done: 3, state: 'done' })).toBe(100)
    expect(measuredPercent({ ...speech, total: 0 })).toBeNull()
    expect(measuredPercent({ ...speech, total: 300 })).toBeNull()
    expect(measuredPercent({ ...speech, kind: 'explain', activity: { stage: 'explain', units: { done: 1, total: 4 } } })).toBe(25)
    expect(measuredPercent({ ...speech, kind: 'align' })).toBeNull()
  })
  test('合起来说一句', () => {
    expect(summary([])).toBeNull()
    expect(summary([job('a', { state: 'running', done: 1 }), job('b')])).toEqual({ percent: 50, state: 'running', kind: 'import' })
    expect(summary([job('a', { state: 'running', done: 1 }), job('b', { kind: 'upload', state: 'running' })])?.percent).toBeNull()
    expect(summary([job('a', { state: 'paused' })])?.state).toBe('paused')
    expect(summary([job('a', { state: 'running' }), job('b', { state: 'paused', error: 'openrouter.credit' })])?.state).toBe('stopped')
    expect(summary([job('a', { state: 'done', kind: 'align' })])).toEqual({ percent: 100, state: 'done', kind: 'align' })
  })
})

/** 一种假的任务：一共几份，做到哪一份由测试放行 */
function fake(paid: boolean, total = 3) {
  /** 每件事存下了哪几份 */
  const saved = new Map<string, number[]>()
  const asked: string[] = []
  const errors: (string | undefined)[] = []
  let open = 0
  let most = 0
  const kind: Kind = {
    lane: paid ? 'paid' : 'local',
    async open({ id }): Promise<Runner | null> {
      const mine = saved.get(id) ?? []
      saved.set(id, mine)
      if (mine.length >= total) return null
      open++
      most = Math.max(most, open)
      return {
        async step() {
          if (mine.length >= total) return null
          asked.push(`${id}${mine.length}`)
          await new Promise((done) => setTimeout(done, 1))
          const code = errors.shift()
          if (code) throw new Error(code)
          mine.push(mine.length)
          return { done: mine.length, total, ...(paid ? { cost: 0.5 } : {}) }
        },
        close: () => void open--,
      }
    },
  }
  return { kind, saved, asked, errors, most: () => most, open: () => open }
}
let n = 0
let table: JobTable
let name: string
beforeEach(() => {
  name = `jobs-${++n}`
  table = createJobTable(name)
})
const make = () => createQueue(table, name, async () => undefined)
const align = (id: string): NewJob => ({ id, kind: 'align', bookId: id, done: 0, total: 3 })
const load = (id: string): NewJob => ({ ...align(id), kind: 'import' })
const stateOf = (q: Queue, id: string) => q.jobs.getState()[id]?.state
test('更新只等在途分片落盘，重启不重复付费或唤醒手动暂停', async () => {
  const q = make()
  let start!: () => void
  let finish!: () => void
  const started = new Promise<void>((r) => {
    start = r
  })
  const step = new Promise<void>((r) => {
    finish = r
  })
  const calls: number[] = []
  const kind: Kind = {
    lane: 'paid',
    async open(job) {
      let done = job.done
      return {
        async step() {
          if (done >= 2) return null
          calls.push(done)
          start()
          await step
          return { done: ++done, total: 2, cost: 0.5 }
        },
        close() {},
      }
    },
  }
  q.register('align', kind)
  await table.put(job('manual', { state: 'paused', kind: 'align' }))
  await q.start()
  void q.add(align('book'))
  await started
  const held = q.checkpoint()
  finish()
  await held
  expect(calls).toEqual([0])
  expect((await table.all()).find((j) => j.id === 'book')).toMatchObject({ done: 1, cost: 0.5 })
  const next = make()
  next.register('align', kind)
  await next.start()
  await vi.waitFor(() => expect(stateOf(next, 'book')).toBe('done'))
  expect(stateOf(next, 'manual')).toBe('paused')
  expect(calls).toEqual([0, 1])
})
test('重启时暂停不再匹配的付费任务，恢复网络和全部继续都不能绕过条件', async () => {
  const q = make()
  let current = false
  const open = vi.fn(async () => null)
  q.register('explain', { lane: 'paid', canRun: () => current, open })
  await table.put(job('old', { kind: 'explain', state: 'running' }))
  await table.put(job('offline', { kind: 'explain', state: 'paused', error: 'offline' }))
  await q.start()
  q.recovered('offline')
  q.resume('old')
  q.resumeAll()
  expect([stateOf(q, 'old'), stateOf(q, 'offline')]).toEqual(['paused', 'paused'])
  expect(open).not.toHaveBeenCalled()
  current = true
  q.recovered('offline')
  expect(open).not.toHaveBeenCalled()
  q.resume('old')
  await vi.waitFor(() => expect(stateOf(q, 'old')).toBe('done'))
  expect(stateOf(q, 'offline')).toBe('paused')
  expect(open).toHaveBeenCalledOnce()
})
test('手动暂停、同一故障和单项失败分开恢复，跳过已换语言和撤销授权的任务', async () => {
  const q = make()
  q.register('explain', { lane: 'paid', canRun: (j) => j.id !== 'changed', open: async () => null })
  vi.spyOn(table, 'check').mockReturnValue('cancel')
  const entries = ['first', 'second', 'manual', 'changed', 'failed', 'cancelled'].map((id) => job(id, { kind: 'explain', state: id === 'failed' ? 'failed' : 'paused', error: id === 'manual' ? null : id === 'failed' ? 'storage.paid' : 'offline', ...(id === 'cancelled' && { permit: 'stopped' }) }))
  q.jobs.setState(Object.fromEntries(entries.map((j) => [j.id, j])))
  expect(entries.filter((j) => q.canResume(j, 'offline')).map((j) => j.id)).toEqual(['first', 'second'])
  expect(entries.filter((j) => q.canResume(j)).map((j) => j.id)).toEqual(['manual'])
  q.recovered('offline')
  await vi.waitFor(() => expect(stateOf(q, 'second')).toBe('done'))
  expect(stateOf(q, 'manual')).toBe('paused')
  q.resumeAll()
  await vi.waitFor(() => expect(stateOf(q, 'manual')).toBe('done'))
  expect(entries.map((j) => stateOf(q, j.id))).toEqual(['done', 'done', 'done', 'paused', 'failed', 'paused'])
})
test('引擎异常 暂停已写入任务表但运行许可撤销失败仍提示并可补存', async () => {
  diagnostics.open('')
  const q = make()
  vi.spyOn(table, 'allow').mockReturnValue('permit')
  vi.spyOn(table, 'check').mockReturnValue('run')
  const revoke = vi
    .spyOn(table, 'stop')
    .mockImplementation(() => undefined)
    .mockImplementationOnce(() => {
      throw new Error('detail')
    })
  const work = vi.fn(async () => {
    q.pause('a')
    return null
  })
  q.register('align', { lane: 'paid', open: async () => ({ step: work, close: () => undefined }) })
  await q.add(align('a'))
  expect((await table.all())[0]?.state).toBe('paused')
  expect(diagnostics.notices.getState()).toMatchObject([{ code: 'storage.pause', retry: expect.any(Function) }])
  await diagnostics.notices.getState()[0]?.retry?.()
  expect(revoke).toHaveBeenCalledTimes(2)
  expect(work).toHaveBeenCalledOnce()
})
test('引擎异常 付费缓存读失败直接停止不按网络失败重做', async () => {
  const q = make()
  const open = vi.fn(async () => {
    throw new Error('storage.cache')
  })
  q.register('align', { lane: 'paid', open })
  await q.add(align('a'))
  expect(open).toHaveBeenCalledOnce()
  expect(q.jobs.getState().a).toMatchObject({ state: 'failed', error: 'storage.cache' })
})
test('不知道有没有计费的，停下来等人看，不自己再试；又确认了一次费用才当作同意重发', async () => {
  const q = make()
  const asked: (boolean | undefined)[] = []
  const open = vi.fn<Kind['open']>(async (_job, _running, manual) => {
    asked.push(manual)
    if (asked.length === 1) throw new Error('jobs.uncertain')
    return null
  })
  q.register('align', { lane: 'paid', open })
  await q.add(align('a'))
  expect(open).toHaveBeenCalledOnce()
  expect(q.jobs.getState().a).toMatchObject({ state: 'failed', error: 'jobs.uncertain' })
  await q.add(align('a'))
  expect(asked).toEqual([false, true])
})
test('引擎异常 清理已完成任务失败只写日志且不恢复旧任务', async () => {
  diagnostics.open('')
  await table.put(job('done', { state: 'done' }))
  vi.spyOn(table, 'remove').mockRejectedValueOnce(new Error('private-error'))
  const q = make()
  await q.start()
  expect(q.jobs.getState()).toEqual({})
  expect(diagnostics.export()).toContain('storage.cleanup')
  expect(diagnostics.notices.getState()).toEqual([])
})

test('花钱的一件一件做，记下花了多少，做完留在列表里；不花钱的做完就不列了', async () => {
  const q = make()
  const [paid, free] = [fake(true), fake(false)]
  q.register('align', paid.kind)
  q.register('import', free.kind)
  await Promise.all([q.add(align('a')), q.add(align('b')), q.add(load('c')), q.add(load('d')), q.add(load('e'))])
  expect(paid.most()).toBe(1)
  expect(free.most()).toBe(2)
  expect(paid.asked).toEqual(['a0', 'a1', 'a2', 'b0', 'b1', 'b2'])
  expect(q.jobs.getState()).toMatchObject({ a: { state: 'done', done: 3, cost: 1.5 }, b: { state: 'done' } })
  expect(Object.keys(q.jobs.getState()).sort()).toEqual(['a', 'b'])
  expect([paid.open(), free.open()]).toEqual([0, 0])
})
test('同一件事不会排两次', async () => {
  const q = make()
  const k = fake(true)
  q.register('align', k.kind)
  await Promise.all([q.add(align('a')), q.add(align('a'))])
  expect(k.asked).toEqual(['a0', 'a1', 'a2'])
})
test('排到最前面的下一个做', async () => {
  const q = make()
  const k = fake(true, 1)
  q.register('align', k.kind)
  const all = ['a', 'b', 'c'].map((id) => q.add({ ...align(id), total: 1 }))
  q.first('c')
  await Promise.all(all)
  expect(k.asked).toEqual(['a0', 'c0', 'b0'])
})
test('没有额度时停下，不再问；处理好以后一起继续，做好的不重做', async () => {
  const q = make()
  const k = fake(true)
  q.register('align', k.kind)
  k.errors.push(undefined, 'openrouter.credit', 'openrouter.credit')
  await Promise.all([q.add(align('a')), q.add(align('b'))])
  expect(q.jobs.getState()).toMatchObject({ a: { state: 'paused', error: 'openrouter.credit', done: 1 }, b: { state: 'paused', error: 'openrouter.credit' } })
  expect(k.asked).toEqual(['a0', 'a1', 'b0'])
  expect(Object.values(q.jobs.getState()).filter((j) => q.canResume(j, 'openrouter.credit'))).toHaveLength(2)
  q.resumeAll()
  expect(stateOf(q, 'a')).toBe('paused')
  q.resume('b')
  await vi.waitFor(() => expect([stateOf(q, 'a'), stateOf(q, 'b')]).toEqual(['paused', 'done']))
  q.recovered('openrouter.credit')
  await vi.waitFor(() => expect(stateOf(q, 'a')).toBe('done'))
  expect(k.saved.get('a')).toEqual([0, 1, 2])
})
test('偶尔出错再试，三次都不行才算没做成；不花钱的不重试', async () => {
  const q = make()
  const [paid, free] = [fake(true), fake(false)]
  q.register('align', paid.kind)
  q.register('import', free.kind)
  paid.errors.push('busy', 'busy')
  await q.add(align('a'))
  expect(stateOf(q, 'a')).toBe('done')
  paid.errors.push('busy', 'busy', 'busy')
  await q.add(align('b'))
  expect(q.jobs.getState().b).toMatchObject({ state: 'failed', error: 'busy' })
  free.errors.push('https://example.com/?key=secret')
  await q.add(load('c'))
  expect(q.jobs.getState().c).toMatchObject({ state: 'failed', error: 'unknown' })
  expect(free.asked).toEqual(['c0'])
})
test('再试也一样的错，马上说没做成，不再花钱', async () => {
  const q = make()
  const paid = fake(true)
  q.register('align', { ...paid.kind, hopeless: (code) => code === 'align.nothing' })
  paid.errors.push('align.nothing')
  await q.add(align('a'))
  expect(q.jobs.getState().a).toMatchObject({ state: 'failed', error: 'align.nothing' })
  expect(paid.asked).toHaveLength(1)
})
test('取消可以撤销，接着原来的地方做', async () => {
  const q = make()
  const k = fake(true)
  q.register('align', k.kind)
  k.errors.push(undefined, 'openrouter.credit')
  await q.add(align('a'))
  const undo = q.cancel('a')
  expect(q.jobs.getState().a).toBeUndefined()
  undo()
  expect(q.jobs.getState().a).toMatchObject({ state: 'paused', done: 1, cost: 0.5 })
})
test('密钥换好、额度加上以后，自己接着做', async () => {
  watchServices()
  const k = fake(true)
  queue.register('align', k.kind)
  k.errors.push('openrouter.credit')
  await queue.add(align('auto'))
  expect(queue.jobs.getState().auto).toMatchObject({ state: 'paused', error: 'openrouter.credit' })
  const on = { state: 'on', tail: '1234', problem: null } as const
  openrouter.connection.setState({ ...on, usage: { used: 5, limit: 5 } })
  expect(queue.jobs.getState().auto?.state).toBe('paused')
  openrouter.connection.setState({ ...on, usage: { used: 5, limit: 10 } })
  await vi.waitFor(() => expect(queue.jobs.getState().auto?.state).toBe('done'))
})
test('全部暂停，再全部继续', async () => {
  const q = make()
  const k = fake(true)
  q.register('align', k.kind)
  const both = [q.add(align('a')), q.add(align('b'))]
  q.pauseAll()
  await Promise.all(both)
  expect([stateOf(q, 'a'), stateOf(q, 'b')]).toEqual(['paused', 'paused'])
  q.resumeAll()
  await vi.waitFor(() => expect([stateOf(q, 'a'), stateOf(q, 'b')]).toEqual(['done', 'done']))
})

describe('关掉再打开', () => {
  const allowStorage = () => {
    const local = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => local.get(key) ?? null, setItem: (key: string, value: string) => local.set(key, value), removeItem: (key: string) => local.delete(key) })
    return local
  }
  test('未暂停的旧进度可继续，另一页撤销许可后即使广播迟到也不再发下一份', async () => {
    const local = allowStorage()
    try {
      const permit = table.allow()
      if (!permit) throw new Error('没有运行许可')
      await table.put(job('paid', { kind: 'align', state: 'running', permit, done: 1 }))
      const q = make()
      const paid = fake(true)
      q.register('align', {
        ...paid.kind,
        open: async (job, running) => {
          const runner = await paid.kind.open(job, running)
          if (!runner) return null
          return {
            ...runner,
            async step() {
              const result = await runner.step()
              if (job.permit) table.stop(job.permit, false)
              return result
            },
          }
        },
      })
      await q.start()
      await vi.waitFor(() => expect(stateOf(q, 'paid')).toBe('paused'))
      expect(paid.asked).toHaveLength(1)
      q.register('align', paid.kind)
      q.resume('paid')
      await vi.waitFor(() => expect(stateOf(q, 'paid')).toBe('done'))
      expect(local.size).toBe(0)
      expect(paid.asked).toHaveLength(3)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  test('断网恢复换用新许可，做完时不会留着旧许可', async () => {
    const local = allowStorage()
    try {
      const q = make()
      const paid = fake(true)
      paid.errors.push('offline')
      q.register('align', paid.kind)
      await q.add(align('paid'))
      expect(local.size).toBe(1)
      q.recovered('offline')
      await vi.waitFor(() => expect(stateOf(q, 'paid')).toBe('done'))
      expect(local.size).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  test.each(['pause', 'cancel'] as const)('任务表存不下 %s 操作时明确提示，重开不会继续扣费，可以只重试存盘', async (action) => {
    diagnostics.open('')
    allowStorage()
    try {
      const q = make()
      const next = fake(true)
      const started = Promise.withResolvers<void>()
      const hold = Promise.withResolvers<void>()
      let sent = false
      q.register('align', {
        lane: 'paid',
        open: async () => ({
          step: async () => {
            if (sent) return null
            sent = true
            started.resolve()
            await hold.promise
            return { done: 1, total: 3 }
          },
          close() {},
        }),
      })
      const rest = q.add(align('private-book'))
      await started.promise
      await table.all()
      const fail = () => Promise.reject(new DOMException('full', 'QuotaExceededError'))
      vi.spyOn(table, 'change').mockImplementation(fail)
      vi.spyOn(table, 'put').mockImplementation(fail)
      vi.spyOn(table, 'remove').mockImplementation(fail)
      q[action]('private-book')
      hold.resolve()
      await rest
      vi.restoreAllMocks()
      const reopened = createQueue(createJobTable(name), name)
      reopened.register('align', next.kind)
      await reopened.start()
      expect(stateOf(reopened, 'private-book')).toBe(action === 'pause' ? 'paused' : undefined)
      expect(next.asked).toEqual([])
      const notice = diagnostics.notices.getState().find((n) => n.code === 'storage.pause')
      expect(notice).toMatchObject({ level: 'critical', area: 'jobs', retry: expect.any(Function) })
      await notice?.retry?.()
      expect((await table.all())[0]?.state).toBe(action === 'pause' ? 'paused' : undefined)
      expect(diagnostics.export()).toContain(`task.${action}`)
      expect(diagnostics.export()).not.toContain('private-book')
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })
  test('付费任务没有存下时不开始请求，重试只把停止状态写回本机', async () => {
    diagnostics.open('')
    const q = make()
    const paid = fake(true)
    q.register('align', paid.kind)
    vi.spyOn(table, 'put').mockRejectedValueOnce(new Error('disk'))
    await q.add(align('p'))
    expect(paid.asked).toEqual([])
    expect(q.jobs.getState().p).toMatchObject({ state: 'failed', error: 'storage.paid' })
    const notice = diagnostics.notices.getState().find((n) => n.code === 'storage.paid')
    expect(notice?.level).toBe('critical')
    await notice?.retry?.()
    expect((await table.all())[0]?.state).toBe('failed')
    expect(paid.asked).toEqual([])
  })
  test('做到一半的接着做，自己暂停的不动，做完的清掉，没有额度的再试一次', async () => {
    for (const j of [job('half', { state: 'running', done: 1 }), job('mine', { state: 'paused' }), job('old', { kind: 'align', state: 'done' }), job('poor', { kind: 'align', state: 'paused', error: 'openrouter.credit' }), job('bad', { kind: 'align', state: 'failed', error: 'busy' })]) await table.put(j)
    const q = make()
    const [paid, free] = [fake(true), fake(false)]
    q.register('align', paid.kind)
    q.register('import', free.kind)
    await q.start()
    await vi.waitFor(() => expect(q.jobs.getState()).toMatchObject({ poor: { state: 'done' }, mine: { state: 'paused' }, bad: { state: 'failed' } }))
    await vi.waitFor(() => expect(Object.keys(q.jobs.getState()).sort()).toEqual(['bad', 'mine', 'poor']))
    expect(free.asked[0]).toBe('half0')
    expect((await table.all()).map((j) => j.id).sort()).toEqual(['bad', 'mine', 'poor'])
  })
})

test('两个标签页：只有一个在做，另一个看得到进度，也能让它停下', async () => {
  const [a, b] = [make(), make()]
  const [here, there] = [fake(true, 50), fake(true, 50)]
  a.register('align', here.kind)
  b.register('align', there.kind)
  const rest = a.add({ ...align('x'), total: 50 })
  await vi.waitFor(() => expect(b.jobs.getState().x?.done).toBeGreaterThan(1))
  b.pause('x')
  await rest
  expect(stateOf(a, 'x')).toBe('paused')
  expect(there.asked).toEqual([])
  const { length } = here.asked
  expect(length).toBeLessThan(50)
  b.resume('x')
  await vi.waitFor(() => expect(there.asked.length).toBeGreaterThan(1))
  expect(here.asked).toHaveLength(length)
  b.pause('x')
})

test('交接存盘失败不能先显示完成，调度位应交给下一件任务', async () => {
  const q = make()
  const states: string[] = []
  q.jobs.subscribe((rows) => {
    if (rows.a) states.push(rows.a.state)
  })
  q.register('align', {
    lane: 'paid',
    open: async ({ id }) => ({
      step: async () => null,
      close: async () => {
        if (id === 'a') throw Error('write failed')
        return undefined
      },
    }),
  })
  const result = Promise.all([q.add(align('a')), q.add(align('b'))])
  await vi.waitFor(() => expect(stateOf(q, 'b')).toBe('done'))
  await result
  expect(stateOf(q, 'a')).toBe('failed')
  expect(states).not.toContain('done')
})
test('跨页锁被浏览器拒绝后，不能挂住任务或在没有锁时执行付费请求', async () => {
  const q = make()
  const work = fake(true)
  q.register('align', work.kind)
  vi.stubGlobal('navigator', {
    locks: {
      request: async () => {
        throw Error('permission denied')
      },
    },
  })
  try {
    const result = q.add(align('a'))
    await vi.waitFor(() => expect(stateOf(q, 'a')).toBe('failed'))
    await result
    expect(work.asked).toEqual([])
  } finally {
    vi.unstubAllGlobals()
  }
})

test('任务表无法读取时启动失败，不把等待确认的付费任务当作空白队列', async () => {
  const q = make()
  const paid = fake(true)
  q.register('align', paid.kind)
  await table.put(job('old', { kind: 'align', state: 'paused' }))
  vi.spyOn(table, 'all').mockRejectedValueOnce(Error('db unavailable'))
  await expect(q.start()).rejects.toThrow('storage.queue')
  expect(paid.asked).toEqual([])
  await q.start()
  expect(stateOf(q, 'old')).toBe('paused')
  expect(paid.asked).toEqual([])
})
