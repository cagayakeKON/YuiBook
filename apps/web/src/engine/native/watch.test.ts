import { expect, test, vi } from 'vitest'
import { SPACE } from '../../data/index.ts'
import { watchNative } from './watch.ts'

test('回前台立即补读，过期查询和结束后迟到的事件都不能覆盖新进度', async () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
  vi.stubGlobal('document', page)
  type Snapshot = { status: string; done: number; space?: string }
  const old = Promise.withResolvers<Snapshot>()
  const read = vi.fn<() => Promise<Snapshot>>().mockReturnValueOnce(old.promise).mockResolvedValue({ status: 'running', done: 6 })
  const off = vi.fn()
  const seen: number[] = []
  let event: (s: Snapshot) => void = () => {}
  try {
    const result = watchNative<Snapshot, string>({
      id: 'a',
      running: () => true,
      stop: async () => 'paused',
      read,
      progress: (s) => seen.push(s.done),
      listen(fn) {
        event = fn
        return off
      },
      finish: async (s) => s?.status ?? 'lost',
    })
    event({ status: 'done', space: 'elsewhere', done: 90 })
    event({ status: 'running', space: SPACE, done: 2 })
    old.resolve({ status: 'running', done: 1 })
    await old.promise
    expect(seen).toEqual([2])
    page.visibilityState = 'visible'
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(seen).toEqual([2, 6]))
    event({ status: 'done', done: 90 })
    expect(await result).toBe('done')
    event({ status: 'running', done: 3 })
    page.dispatchEvent(new Event('visibilitychange'))
    expect(read).toHaveBeenCalledTimes(2)
    expect(off).toHaveBeenCalledOnce()
    expect(seen).toEqual([2, 6, 90])
  } finally {
    vi.unstubAllGlobals()
  }
})
