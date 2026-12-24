import type { Rung } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { keepSynced, type SyncState } from './keep.ts'
import { ServerTrouble, type Trouble } from './server.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setup(from: { trouble?: Trouble; took?: number; waiting?: number } = {}) {
  /** 每次对的时候要不要拉 */
  const runs: boolean[] = []
  const world = { trouble: null as Trouble | null, visible: true, seen: 0, held: 0, broken: false, waiting: 0, took: 0, signedOut: 0, bells: 0, closed: 0, ...from }
  let state: SyncState = { at: null, working: false, trouble: null, waiting: 0, held: 0 }
  const shown: Partial<SyncState>[] = []
  let ring: (now: Rung) => void = () => {}
  let end = () => {}
  let change: (often: boolean) => void = () => {}
  const keeper = keepSynced(
    {
      async run(pull = true) {
        runs.push(pull)
        if (world.took) await new Promise((r) => setTimeout(r, world.took))
        if (world.trouble) throw new ServerTrouble(world.trouble)
      },
      waiting: async () => {
        if (world.broken) throw Error('storage')
        return world.waiting
      },
      held: () => world.held,
      isBehind: ({ records }) => records !== world.seen,
      onChange(listener) {
        change = listener
        return () => {
          change = () => {}
        }
      },
    },
    {
      set(c) {
        state = { ...state, ...c }
        shown.push(c)
      },
      openBell(onSeq, onEnd) {
        world.bells++
        ;[ring, end] = [onSeq, onEnd]
        return () => world.closed++
      },
      alone: (job) => job(),
      isVisible: () => world.visible,
      onSignedOut: () => world.signedOut++,
    },
  )
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  return { keeper, runs, world, shown, wait, state: () => state, edit: (collection: 'notes' | 'progress' = 'notes') => change(collection === 'progress'), ring: (records: number) => ring({ records, rows: 0, files: 0 }), end: () => end() }
}

describe('什么时候同步', () => {
  test('记录交完了但仍有文件没上传，保留上次全部同步的时间和待传数', async () => {
    const s = setup({ waiting: 3 })
    await s.wait(0)
    expect(s.state()).toMatchObject({ waiting: 3, at: null, trouble: null })
    s.world.waiting = 0
    await s.keeper.now()
    const at = s.state().at
    expect(at).not.toBeNull()
    await s.wait(1000)
    s.world.waiting = 1
    await s.keeper.now()
    expect(s.state()).toMatchObject({ waiting: 1, at })
  })
  test('打开时对一遍，之后没有事就不再问', async () => {
    const s = setup()
    await s.wait(3600_000)
    expect(s.runs).toEqual([true])
    expect(s.state()).toMatchObject({ trouble: null, waiting: 0 })
    expect(s.state().at).not.toBeNull()
  })
  test('改完停一会儿才交，只交一次；一直在改的，隔十秒交一次', async () => {
    const s = setup()
    await s.wait(0)
    s.edit()
    await s.wait(1000)
    s.edit()
    await s.wait(1900)
    expect(s.runs).toHaveLength(1)
    await s.wait(100)
    expect(s.runs).toEqual([true, false])
    for (let i = 0; i < 21; i++) {
      s.edit()
      await s.wait(1000)
    }
    await s.wait(3000)
    expect(s.runs).toHaveLength(5)
  })
  test('读到哪一句一直在变：隔十秒交一次；夹着改了别的，跟着早一点交', async () => {
    const s = setup()
    await s.wait(0)
    for (let i = 0; i < 4; i++) {
      s.edit('progress')
      await s.wait(2400)
    }
    expect(s.runs).toHaveLength(1)
    await s.wait(500)
    expect(s.runs).toHaveLength(2)
    s.edit('progress')
    await s.wait(1000)
    s.edit()
    await s.wait(500)
    s.edit('progress')
    await s.wait(1500)
    expect(s.runs).toHaveLength(3)
  })
  test('服务器说变了才去拉；说的是自己刚交的，不拉', async () => {
    const s = setup()
    await s.wait(0)
    s.world.seen = 5
    s.ring(5)
    await s.wait(0)
    expect(s.runs).toHaveLength(1)
    s.ring(6)
    await s.wait(0)
    expect(s.runs).toEqual([true, true])
  })
  test('正在对的时候又要对，做完再做一遍，不会同时做两份', async () => {
    const s = setup({ took: 1000 })
    void s.keeper.now()
    void s.keeper.now()
    await s.wait(500)
    expect(s.runs).toHaveLength(1)
    await s.wait(5000)
    expect(s.runs).toHaveLength(2)
  })
  test('一闪而过的不说正在同步，做得久了才说', async () => {
    const s = setup()
    await s.wait(1000)
    expect(s.shown).not.toContainEqual({ working: true })
    s.world.took = 1000
    void s.keeper.now()
    await s.wait(500)
    expect(s.state().working).toBe(true)
    await s.wait(1000)
    expect(s.state().working).toBe(false)
  })
})

describe('连不上时', () => {
  test('隔得越来越久再试，改了东西也不多试，只数有几处；联上网马上试', async () => {
    const s = setup({ trouble: 'offline', waiting: 1 })
    await s.wait(0)
    expect(s.state()).toMatchObject({ trouble: 'offline', waiting: 1 })
    s.world.waiting = 2
    s.edit()
    await s.wait(0)
    expect(s.state().waiting).toBe(2)
    await s.wait(4900)
    expect(s.runs).toHaveLength(1)
    await s.wait(200)
    expect(s.runs).toHaveLength(2)
    await s.wait(15_000)
    await s.wait(60_000)
    await s.wait(300_000)
    await s.wait(300_000)
    expect(s.runs).toHaveLength(6)
    s.world.trouble = null
    s.world.waiting = 0
    await s.keeper.now()
    expect(s.runs).toHaveLength(7)
    expect(s.state()).toMatchObject({ trouble: null, waiting: 0 })
  })
  test('登录没有了就停下，不再试', async () => {
    const s = setup()
    await s.wait(0)
    s.world.trouble = 'signedOut'
    s.world.waiting = 3
    await s.keeper.now()
    expect(s.world.signedOut).toBe(1)
    expect(s.state()).toMatchObject({ trouble: 'signedOut', waiting: 3 })
    s.edit()
    await s.keeper.now()
    await s.wait(3600_000)
    expect(s.runs).toHaveLength(2)
    expect(s.world.closed).toBe(1)
  })
  test('只有通知断了：隔一会儿再接，记录照样同步', async () => {
    const s = setup()
    await s.wait(0)
    expect(s.world.bells).toBe(1)
    s.end()
    await s.wait(5000)
    expect(s.world.bells).toBe(2)
    s.end()
    await s.wait(14_000)
    expect(s.world.bells).toBe(2)
    await s.wait(1000)
    expect(s.world.bells).toBe(3)
  })
})

describe('离开和回来', () => {
  test('离开时马上交，不再听通知；没有改过就不发请求；回来再对一遍', async () => {
    const s = setup()
    await s.wait(0)
    s.world.visible = false
    s.keeper.leave()
    await s.wait(0)
    expect(s.runs).toHaveLength(1)
    expect(s.world.closed).toBe(1)
    s.edit()
    s.keeper.leave()
    await s.wait(0)
    expect(s.runs).toEqual([true, false])
    expect(s.world.bells).toBe(1)
    s.world.visible = true
    await s.keeper.now()
    expect(s.runs).toEqual([true, false, true])
    expect(s.world.bells).toBe(2)
  })
  test('停下以后什么都不做', async () => {
    const s = setup()
    await s.wait(0)
    s.edit()
    s.keeper.stop()
    await s.keeper.now()
    await s.wait(60_000)
    expect(s.runs).toHaveLength(1)
  })
})

test('待传数读取也出错时，不能把未传的记录数改为零，后台重试不弹提示', async () => {
  diagnostics.open('test')
  const s = setup({ waiting: 3 })
  await s.wait(0)
  s.world.trouble = 'offline'
  s.world.broken = true
  await s.keeper.now()
  expect(s.state()).toMatchObject({ waiting: 3, trouble: 'offline' })
  expect(diagnostics.notices.getState()).toHaveLength(0)
  expect(diagnostics.export()).toContain('sync.offline')
  s.world.trouble = null
  s.world.broken = false
  s.world.waiting = 0
  await s.keeper.now()
  expect(diagnostics.export()).toContain('sync.done')
})
test('有超限记录时不更新时间，恢复后才显示全部同步', async () => {
  const s = setup()
  s.world.held = 1
  await s.wait(0)
  expect(s.state()).toMatchObject({ at: null, held: 1 })
  s.world.held = 0
  await s.keeper.now()
  expect(s.state().at).not.toBeNull()
})
