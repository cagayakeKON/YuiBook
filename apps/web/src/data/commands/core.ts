import { type CollectionName, merge, type RecordOf, sameContent } from '@yuibook/shared'
import type { z } from 'zod'
import type { Write } from '../db/index.ts'
import type { DataState, DataStore } from '../store.ts'

export interface PlanContext extends DataState {
  now: number
  newId(): string
}
export interface Command<S extends z.ZodType = z.ZodType> {
  name: string
  /** 以后给 agent 看的说明 */
  description: string
  input: S
  plan(context: PlanContext, input: z.output<S>): Write[]
}
export interface Call {
  command: Command
  input: unknown
}

const registry = new Map<string, Command>()
export const allCommands = (): Command[] => [...registry.values()]

/**
 * 一种改动写成一个命令。命令只算出“哪几条记录变成什么”，不自己写数据，
 * 所以撤销不用另外写：记下这几条原来的样子，放回去就行。
 */
export function defineCommand<S extends z.ZodType>(command: Command<S>): (input: z.input<S>) => Call {
  if (registry.has(command.name)) throw new Error(`命令重名：${command.name}`)
  registry.set(command.name, command as unknown as Command)
  return (input) => ({ command: command as unknown as Command, input })
}

type AnyRecord = RecordOf[CollectionName]
const recordAt = ({ records }: DataState, w: Write) => (records[w.collection] as ReadonlyMap<string, AnyRecord>).get(w.id) ?? null
/**
 * 写上什么时候改的。删掉也要写，不然别的设备更早的修改反而显得更新。
 * 总比改之前的那一份晚：这台设备的时间可能慢了。
 */
function stamp(w: Write, now: number, before: AnyRecord | null): Write {
  const at = Math.max(now, (before?.updatedAt ?? 0) + 1)
  return { ...w, at, record: w.record && { ...w.record, updatedAt: at } } as Write
}

export type Undo = () => void
/** 执行一个命令，返回撤销它的函数。撤销只还原它改过的地方，后来别处改的不动 */
export function createRunner(store: DataStore, clock: () => number = Date.now, newId: () => string = () => crypto.randomUUID()) {
  return (call: Call): Undo => {
    const state = store.getState()
    const now = clock()
    const writes = call.command.plan({ ...state, now, newId }, call.command.input.parse(call.input))
    const last = new Map(writes.map((w) => [`${w.collection}/${w.id}`, w]))
    const done = [...last.values()].flatMap((w) => {
      const before = recordAt(state, w)
      // 写了一遍、内容没有变的，不算改过
      return sameContent(before, w.record) ? [] : [{ before, after: stamp(w, now, before) }]
    })
    store.write(done.map((d) => d.after))
    return () => {
      const now = clock()
      const back = done.flatMap(({ before, after }) => {
        const current = recordAt(store.getState(), after)
        // 后来在别处删掉了，或者又加回来了，就不碰它
        if (!current !== !after.record) return []
        const at = after.at ?? 0
        const old = stamp({ ...after, record: before } as Write, Math.max(now, at + 1), current)
        const merged = merge(after.collection, { record: after.record, at }, { record: old.record, at: old.at ?? 0 }, { record: current, at: current?.updatedAt ?? at })
        return [{ ...after, record: merged.record, at: merged.at } as Write]
      })
      store.write(back)
    }
  }
}

export const put = <K extends CollectionName>(collection: K, record: RecordOf[K]): Write => ({ collection, id: record.id, record }) as Write
export const drop = (collection: CollectionName, id: string): Write => ({ collection, id, record: null }) as Write
/** 改一条已有的记录。没有这一条就什么都不做 */
export function patch<K extends CollectionName>(context: PlanContext, collection: K, id: string, change: Partial<RecordOf[K]>): Write[] {
  const old = (context.records[collection] as ReadonlyMap<string, RecordOf[K]>).get(id)
  return old ? [put(collection, { ...old, ...change, updatedAt: context.now })] : []
}
