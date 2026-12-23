import type { Ledger, Real, SoundTable } from '../../data/index.ts'

/** 刚做完的，对方要过一会儿才记好。每次隔这么久再问，都问不到就算了，留着估的 */
const WAITS = [4_000, 20_000, 120_000]
const AT_ONCE = 2
/** 放了这么久的不再问 */
const OLD = 2 * 86_400_000

export interface Settling {
  ledger: Ledger
  table: Pick<SoundTable, 'change'>
  ask(id: string): Promise<Real | null>
  now?(): number
  wait?(ms: number): Promise<unknown>
}
/**
 * 朗读的回答里只有声音，没有花了多少。先按长度估，再到这里慢慢问实际的数字。
 * 没问完就关掉了，下次打开接着问。返回的函数叫它看看有没有要问的。
 */
export function createSettler({ ledger, table, ask, now = Date.now, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: Settling): () => Promise<void> {
  const busy = new Set<string>()
  const settle = async (id: string, sound: string, at: number) => {
    const age = now() - at
    for (const [i, ms] of (age > OLD ? [] : WAITS).entries()) {
      await wait(i ? ms : Math.max(0, ms - age))
      const real = await ask(id).catch(() => null)
      if (!real) continue
      await ledger.settle(id, real)
      await table.change(sound, () => ({ input: real.input, output: real.output, cost: real.cost }))
      return
    }
    await ledger.settle(id, null)
  }
  const pump = async (): Promise<void> => {
    const list = await ledger.unsettled()
    await Promise.all(
      list
        .filter((u) => !busy.has(u.id))
        .slice(0, Math.max(0, AT_ONCE - busy.size))
        .map(async (u) => {
          busy.add(u.id)
          await settle(u.id, u.sound, u.at).catch(() => undefined)
          busy.delete(u.id)
          return pump()
        }),
    )
  }
  return () => pump().catch(() => undefined)
}
