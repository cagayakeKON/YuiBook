import Dexie, { liveQuery, type Table } from 'dexie'
import type { ModelUse } from '../settings.ts'
import { rememberUnsent, type Unsent } from '../unsent.ts'

/** 花了什么。都能加起来，所以同一天同样的合成一行 */
export interface Spent {
  requests: number
  input: number
  output: number
  /** 输入里从对方的缓存读的，输出里用来思考的 */
  cached: number
  reasoning: number
  /** 念的、听的声音有多长 */
  seconds: number
  /** 美元 */
  cost: number
  /** 有几次的数字是估的 */
  guessed: number
  /** 用本机存着的声音，没有再花钱：几次，省了多少 */
  reused: number
  savedCost: number
  savedTokens: number
}
export interface What {
  use: ModelUse
  model: string
  /** 不属于哪本书的是 null，例如单词 */
  bookId: string | null
}
export interface UsageRow extends What, Spent {
  /** 哪一天、做什么、哪个模型、哪本书 */
  id: string
  /** 那台设备当地的日期 2026-12-23 */
  day: string
}
/** 先按估的记，以后再去问实际的 */
export interface Unsettled extends What {
  /** 请求的编号 */
  id: string
  day: string
  /** 估的 */
  input: number
  output: number
  cost: number
  /** 是为了哪个声音。问到以后，声音上记的也改掉 */
  sound: string
  at: number
}
export type Real = Pick<Spent, 'input' | 'output' | 'cached' | 'reasoning' | 'cost'>
export interface Ledger {
  add(what: What, spent: Partial<Spent>, unsettled?: { id: string; sound: string }, dedupKey?: string): Promise<void>
  /** 还没有问到实际数字的 */
  unsettled(): Promise<Unsettled[]>
  /** 问到了，把估的换掉。null 是问不到，留着估的 */
  settle(id: string, real: Real | null): Promise<void>
  /** 从这一天起的每一行 */
  since(day: string): Promise<UsageRow[]>
  /** 每次变了都通知，别的标签页里变的也算 */
  watch(day: string, listener: (rows: UsageRow[]) => void, failed: () => void): () => void
}

const NOTHING: Spent = { requests: 0, input: 0, output: 0, cached: 0, reasoning: 0, seconds: 0, cost: 0, guessed: 0, reused: 0, savedCost: 0, savedTokens: 0 }
const KEYS = Object.keys(NOTHING) as (keyof Spent)[]
export function sumOf(rows: readonly Spent[]): Spent {
  const out = { ...NOTHING }
  for (const row of rows) for (const k of KEYS) out[k] += row[k]
  return out
}
export const dayOf = (time: number): string => {
  const d = new Date(time)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export class Usage extends Dexie {
  days!: Table<UsageRow, string>
  unsettled!: Table<Unsettled, string>
  unsent!: Table<Unsent, string>
  applied!: Table<{ id: string; at: number }, string>
  constructor(name: string, { fromServer = false } = {}) {
    super(name)
    this.version(1).stores({ days: 'id, day', unsettled: 'id' })
    this.version(2).stores({ days: 'id, day', unsettled: 'id', unsent: 'id, table' })
    this.version(3).stores({ days: 'id, day', unsettled: 'id', unsent: 'id, table', applied: 'id' })
    if (!fromServer) rememberUnsent(this, ['days'])
  }
}
/** 每台设备只记自己花的。别的设备的也放在 days 里，编号前面有 @ 和那台设备的号，看的时候加在一起 */
export function createLedger(name: string, now: () => number = Date.now): Ledger {
  const db = new Usage(name)
  const plus = async (day: string, { use, model, bookId }: What, spent: Partial<Spent>) => {
    const id = [day, use, model, bookId ?? ''].join('|')
    const old = (await db.days.get(id)) ?? { id, day, use, model, bookId, ...NOTHING }
    await db.days.put({ ...old, ...sumOf([old, { ...NOTHING, ...spent }]) })
  }
  const since: Ledger['since'] = (day) => db.days.where('day').aboveOrEqual(day).toArray()
  return {
    add: (what, spent, later, dedupKey) =>
      db.transaction('rw', db.days, db.unsettled, db.applied, async () => {
        if (dedupKey) {
          if (await db.applied.get(dedupKey)) return
          await db.applied.put({ id: dedupKey, at: now() })
        }
        const day = dayOf(now())
        await plus(day, what, spent)
        const { input = 0, output = 0, cost = 0 } = spent
        if (later) await db.unsettled.put({ ...later, use: what.use, model: what.model, bookId: what.bookId, day, input, output, cost, at: now() })
      }),
    unsettled: () => db.unsettled.toArray(),
    settle: (id, real) =>
      db.transaction('rw', db.days, db.unsettled, async () => {
        const it = await db.unsettled.get(id)
        if (!it) return
        await db.unsettled.delete(id)
        // 记在花钱的那一天，不是问到的那一天
        if (real) await plus(it.day, it, { ...real, input: real.input - it.input, output: real.output - it.output, cost: real.cost - it.cost, guessed: -1 })
      }),
    since,
    watch(day, listener, failed) {
      const { unsubscribe } = liveQuery(() => since(day)).subscribe({ next: listener, error: failed })
      return unsubscribe
    },
  }
}
