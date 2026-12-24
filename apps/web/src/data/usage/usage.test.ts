import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { createSettler } from '../../engine/speech/settling.ts'
import { createLedger, dayOf, type Real, sumOf } from './index.ts'

let n = 0
const NOON = new Date(2026, 11, 23, 12).getTime()
const DAY = 86_400_000
function open() {
  const clock = { now: NOON }
  const ledger = createLedger(`usage-${++n}`, () => clock.now)
  const at = (t: number) => {
    clock.now = t
  }
  return { ledger, at, all: () => ledger.since('0000') }
}
const speech = (bookId: string | null, model = 'tts') => ({ use: 'speech' as const, model, bookId })

test('同一天、同样的用途、模型、书合成一行，别的分开', async () => {
  const { ledger, at, all } = open()
  await Promise.all(Array.from({ length: 20 }, () => ledger.add(speech('b1'), { requests: 1, output: 10, cost: 0.01 })))
  await ledger.add(speech(null), { requests: 1 })
  await ledger.add({ use: 'text', model: 'tts', bookId: 'b1' }, { requests: 1 })
  at(NOON + DAY)
  await ledger.add(speech('b1'), { requests: 1 })
  const rows = await all()
  expect(rows).toHaveLength(4)
  expect(rows.find((r) => r.day === '2026-12-23' && r.bookId === 'b1' && r.use === 'speech')).toMatchObject({ requests: 20, output: 200, cost: expect.closeTo(0.2) })
  expect(await ledger.since('2026-12-24')).toHaveLength(1)
})
test('日期是当地的，不是格林威治的', () => {
  expect(dayOf(new Date(2026, 0, 2, 0, 5).getTime())).toBe('2026-01-02')
  expect(dayOf(new Date(2026, 0, 2, 23, 55).getTime())).toBe('2026-01-02')
})
test('变了就通知', async () => {
  const { ledger } = open()
  const seen: number[] = []
  const stop = ledger.watch(
    '0000',
    (rows) => seen.push(rows.length),
    () => expect.fail('用量订阅读取失败'),
  )
  await vi.waitFor(() => expect(seen).toEqual([0]))
  await ledger.add(speech('b1'), { requests: 1 })
  await vi.waitFor(() => expect(seen.at(-1)).toBe(1))
  stop()
})

test('用量订阅读取失败时通知调用者，取消后重新订阅能看到原来的记录', async () => {
  const { ledger } = open()
  await ledger.add(speech('b1'), { requests: 1 })
  const original = IDBIndex.prototype.getAll
  const read = vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(function (this: IDBIndex, ...args) {
    if (this.name === 'day' && this.objectStore.name === 'days') throw new DOMException('read', 'UnknownError')
    return original.apply(this, args)
  })
  const failed = vi.fn()
  const seen = vi.fn()
  const stop = ledger.watch('0000', seen, failed)
  try {
    await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce())
    expect(seen).not.toHaveBeenCalled()
  } finally {
    stop()
    read.mockRestore()
  }
  const again = ledger.watch('0000', seen, failed)
  try {
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith([expect.objectContaining({ bookId: 'b1', requests: 1 })]))
    expect(failed).toHaveBeenCalledOnce()
  } finally {
    again()
  }
})

describe('先估，再换成实际的', () => {
  const real: Real = { input: 30, output: 60, cached: 5, reasoning: 0, cost: 0.02 }
  const setup = (ask: (id: string) => Promise<Real | null>, now = () => NOON) => {
    const it = open()
    const changed: [string, unknown][] = []
    const waited: number[] = []
    const settle = createSettler({
      ledger: it.ledger,
      table: { change: async (key, change) => void changed.push([key, change({} as never)]) },
      ask,
      now,
      wait: async (ms) => waited.push(ms),
    })
    const guess = (id: string) => it.ledger.add(speech('b1'), { requests: 1, input: 20, output: 50, cost: 0.01, guessed: 1 }, { id, sound: `sound-${id}` })
    return { ...it, changed, waited, settle, guess }
  }
  test('问到了就换掉，记在花钱的那一天，声音上记的也改', async () => {
    const { ledger, at, all, changed, settle, guess } = setup(async () => real)
    await guess('a')
    await guess('b')
    at(NOON + DAY)
    await settle()
    expect(await all()).toEqual([expect.objectContaining({ day: '2026-12-23', requests: 2, input: 60, output: 120, cached: 10, cost: expect.closeTo(0.04), guessed: 0 })])
    expect(changed).toEqual([
      ['sound-a', { input: 30, output: 60, cost: 0.02 }],
      ['sound-b', { input: 30, output: 60, cost: 0.02 }],
    ])
    expect(await ledger.unsettled()).toEqual([])
  })
  test('已经问到的用量写入失败，重试只补存，不再向供应商查询', async () => {
    diagnostics.open('')
    const ask = vi.fn(async () => real)
    const { ledger, all, settle, guess } = setup(ask)
    await guess('a')
    vi.spyOn(ledger, 'settle').mockRejectedValueOnce(new Error('disk'))
    await settle()
    await settle()
    expect(ask).toHaveBeenCalledTimes(1)
    const notice = diagnostics.notices.getState()[0]
    expect(notice?.code).toBe('storage.usage')
    await notice?.retry?.()
    expect(sumOf(await all())).toMatchObject({ requests: 1, guessed: 0, output: 60 })
  })
  test('刚做完的对方还没有记好，过一会儿再问', async () => {
    let times = 0
    const { all, settle, guess, waited } = setup(async () => (++times < 3 ? null : real))
    await guess('a')
    await settle()
    expect(waited).toEqual([4_000, 20_000, 120_000])
    expect(sumOf(await all())).toMatchObject({ guessed: 0, output: 60 })
  })
  test('一直问不到，留着估的，以后不再问', async () => {
    const { ledger, all, settle, guess } = setup(async () => Promise.reject(new Error('offline')))
    await guess('a')
    await settle()
    expect(sumOf(await all())).toMatchObject({ guessed: 1, output: 50 })
    expect(await ledger.unsettled()).toEqual([])
  })
  test('很多条一起，也都问完，每条只换一次', async () => {
    const asked: string[] = []
    const { all, settle, guess } = setup(async (id) => {
      asked.push(id)
      return real
    })
    for (let i = 0; i < 9; i++) await guess(`g${i}`)
    await Promise.all([settle(), settle()])
    await vi.waitFor(async () => expect(sumOf(await all())).toMatchObject({ guessed: 0, output: 540 }))
    expect(asked.sort()).toEqual(Array.from({ length: 9 }, (_, i) => `g${i}`))
  })
  test('放了好几天的不再问', async () => {
    const ask = vi.fn(async () => real)
    const { settle, guess } = setup(ask, () => NOON + 5 * DAY)
    await guess('a')
    await settle()
    expect(ask).not.toHaveBeenCalled()
  })
})
