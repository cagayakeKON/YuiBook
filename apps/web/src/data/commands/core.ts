import type { CollectionName, RecordOf } from '@yuibook/shared'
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

export type Undo = () => void
/** 执行一个命令，返回撤销它的函数。撤销只还原它碰过的那几条，不动别的 */
export function createRunner(store: DataStore, clock: () => number = Date.now, newId: () => string = () => crypto.randomUUID()) {
  return (call: Call): Undo => {
    const state = store.getState()
    const input = call.command.input.parse(call.input)
    const writes = call.command.plan({ ...state, now: clock(), newId }, input)
    const last = new Map(writes.map((w) => [`${w.collection}/${w.id}`, w]))
    const before = [...last.values()].map((w) => {
      const map = state.records[w.collection] as ReadonlyMap<string, RecordOf[CollectionName]>
      return { collection: w.collection, id: w.id, record: map.get(w.id) ?? null } as Write
    })
    store.write([...last.values()])
    return () => store.write(before)
  }
}

export const put = <K extends CollectionName>(collection: K, record: RecordOf[K]): Write => ({ collection, id: record.id, record }) as Write
export const drop = (collection: CollectionName, id: string): Write => ({ collection, id, record: null }) as Write
/** 改一条已有的记录。没有这一条就什么都不做 */
export function patch<K extends CollectionName>(context: PlanContext, collection: K, id: string, change: Partial<RecordOf[K]>): Write[] {
  const old = (context.records[collection] as ReadonlyMap<string, RecordOf[K]>).get(id)
  return old ? [put(collection, { ...old, ...change, updatedAt: context.now })] : []
}
