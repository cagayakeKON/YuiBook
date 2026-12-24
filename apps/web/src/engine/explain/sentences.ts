import { chapterOf, type Explained } from '@yuibook/shared'
import { createStore } from 'zustand/vanilla'
import { type ExplainRow, type ExplainTable, explainPrefix, nameHere } from '../../data/index.ts'
import { readPaid, explanationWrites as writes } from '../save.ts'
import { codeOf } from '../send.ts'
import type { Ask } from './ask.ts'
import { calm } from './calm.ts'
import { fillWords, type Job, makeBatch, optionalWords, refusedRow } from './make.ts'
import { bare } from './near.ts'
import type { Read } from './read.ts'

/** 正在做的一句，或者刚才没有做成的 */
export interface Asking {
  /** wait 在排队；ask 问出去了；failed 没有做成 */
  state: 'wait' | 'ask' | 'failed'
  /** 从什么时候开始等 */
  since: number
  /** 为什么没有做成 */
  code?: string
  /** 已经写出来的那一部分 */
  part?: Explained
  /** 本来就有，正在重新解释。做好以前还看旧的 */
  redo?: true
}
export interface ExplainTools {
  table: Pick<ExplainTable, 'get' | 'put'>
  ask: Ask
  /** 存第一句以前，请浏览器不要自动清理 */
  keep(): void
  /** 存好了，马上放到画面上 */
  shown(): void
  /** 存不下，只放在内存里，这次打开还能看 */
  hold(row: ExplainRow): void
  now?(): number
}
/** 排到了才去凑前后文，那时人名表可能已经有了。句子没有了就是 null */
export type Prepare = () => Promise<Job | null>

/** 最多同时问几句；其中提前做的最多几句，好让刚点的马上能问 */
const AT_ONCE = 3
const EARLY = 2
/** 写错了的，自动再问一次 */
const TRIES = 2

/** 要一句解释：先查，没有才请求。别处只能从这里要，这样才不会多花钱 */
export function createExplainer({ table, ask, keep, shown, hold, now = Date.now }: ExplainTools) {
  const asking = createStore<Record<string, Asking>>(() => ({}))
  const set = (key: string, change: Partial<Asking> | null) =>
    asking.setState((all) => {
      if (change) return { ...all, [key]: { state: 'wait', since: now(), ...all[key], ...change } }
      const { [key]: _, ...rest } = all
      return rest
    }, true)

  interface Waiting {
    key: string
    early: boolean
    order: number
    go(): Promise<unknown>
    drop(): void
  }
  const waiting: Waiting[] = []
  let busy = 0
  let early = 0
  let order = 0
  let kept = false
  /** 刚点的先做；提前做的排在后面，按顺序来 */
  const pump = () => {
    while (busy < AT_ONCE) {
      const [first] = waiting.filter((w) => !w.early).sort((a, b) => b.order - a.order)
      const next = first ?? (early < EARLY ? waiting.find((w) => w.early) : undefined)
      if (!next) return
      waiting.splice(waiting.indexOf(next), 1)
      const mine = next.early
      busy++
      if (mine) early++
      void next.go().finally(() => {
        busy--
        if (mine) early--
        pump()
      })
    }
  }
  const underway = new Map<string, Promise<ExplainRow | null>>()
  const alone = <T>(key: string, work: () => Promise<T>): Promise<T> => (globalThis.navigator?.locks ? (navigator.locks.request(nameHere(`yuibook.explain.${key}`), work) as Promise<T>) : work())

  const pending = new Map<string, ExplainRow>()
  const save = async (row: ExplainRow): Promise<() => Promise<void>> => {
    if (!kept) keep()
    kept = true
    let back: (() => Promise<void>) | undefined
    pending.set(row.key, row)
    const clear = () => {
      if (pending.get(row.key) === row) pending.delete(row.key)
    }
    const group = explainPrefix(row.bookId, row.native, chapterOf(row.sentenceId))
    await writes
      .save(
        group,
        async (retry) => {
          if (retry && ((await table.get(row.key))?.madeAt ?? 0) > row.madeAt) return clear()
          if (pending.get(row.key) !== row) return
          back = await table.put([row])
          clear()
          shown()
        },
        'storage.answer',
      )
      .catch(() => hold(row))
    return async () => {
      clear()
      await back?.()
    }
  }
  const askFor = (job: Job): Ask => {
    const group = explainPrefix(job.bookId, job.native, chapterOf(job.lines[0]?.id ?? ''))
    return (prompt, how, stream) => {
      writes.check(group)
      return ask(prompt, { ...how, running: () => !writes.blocked(group) }, stream)
    }
  }
  /** 问一句。写错了再问一次，缺词的只补缺的 */
  async function request(job: Job, onPart: (read: Read) => void): Promise<ExplainRow> {
    let code = 'explain.bad'
    for (let n = 0; n < TRIES; n++) {
      const { rows, failed } = await makeBatch({ ask: askFor(job), now }, n && code === 'content' ? bare(job) : job, 'now', { onPart }).catch((error) => {
        if (codeOf(error) !== 'content') throw error
        return { rows: [], failed: new Map([[0, 'content']]) }
      })
      const [row] = rows
      // 补不到也不要紧，有的先给
      if (row) return (await optionalWords({ ask: askFor(job) }, job, [row], 'now'))[0] ?? row
      code = failed.get(0) ?? code
      if (code !== 'explain.bad' && code !== 'content') break
    }
    throw new Error(code)
  }

  interface Want {
    /** 提前做的，没有人在等 */
    early?: boolean
    /** 就算有了也重新做 */
    fresh?: boolean
  }
  /** 没有就去要。同时要同一句的，都等同一个结果；已经发出去的不取消，收到照样存。没有做成时返回 null，原因在 asking 里 */
  function make(key: string, prepare: Prepare, { early: soon = false, fresh = false }: Want, onBack: (back: () => Promise<void>) => void = () => undefined): Promise<ExplainRow | null> {
    const old = underway.get(key)
    if (old) {
      // 正在排队的，点到了就提到前面
      const mine = waiting.find((w) => w.key === key)
      if (mine && !soon) {
        mine.early = false
        mine.order = ++order
        pump()
      }
      return old
    }
    set(key, { state: 'wait', since: now(), code: undefined, part: undefined, ...(fresh ? { redo: true as const } : {}) })
    const work = new Promise<ExplainRow | null>((done) => {
      const go = () =>
        alone(key, async () => {
          const have = fresh ? undefined : (pending.get(key) ?? (await readPaid(() => table.get(key))))
          // 排队的时候，别的标签页或者整章的任务可能已经做好了
          if (have) {
            shown()
            return have
          }
          const job = await prepare()
          if (!job) return null
          set(key, { state: 'ask' })
          const stream = calm<Read>((read) => set(key, { part: read.explained }))
          try {
            const row = await request(job, stream.add)
            onBack(await save(row))
            return row
          } catch (error) {
            // 本来有的不能换成“没有回答”
            if (!fresh && codeOf(error) === 'content') {
              const [row] = refusedRow(job, 0, now())
              if (row) {
                await save(row)
                return row
              }
            }
            throw error
          } finally {
            stream.stop()
          }
        }).then(
          (row) => {
            set(key, null)
            done(row)
          },
          (error) => {
            // 提前做的没做成就算了，点到时再问
            set(key, asked.has(key) ? { state: 'failed', code: codeOf(error), part: undefined } : null)
            done(null)
          },
        )
      waiting.push({
        key,
        early: soon,
        order: ++order,
        go,
        drop() {
          set(key, null)
          done(null)
        },
      })
    }).finally(() => {
      underway.delete(key)
      asked.delete(key)
    })
    underway.set(key, work)
    pump()
    return work
  }
  /** 有人在等的，没做成要说 */
  const asked = new Set<string>()

  return {
    asking,
    /** 点到了一句 */
    get(key: string, prepare: Prepare): Promise<ExplainRow | null> {
      asked.add(key)
      return make(key, prepare, {})
    },
    /** 往后多准备的。正在做、没有做成的不管 */
    prepare(key: string, job: Prepare): void {
      if (!asking.getState()[key]) void make(key, job, { early: true })
    },
    /** 还没有问出去的，提前做的那几句不要了 */
    dropEarly(): void {
      for (const w of waiting.filter((x) => x.early && !asked.has(x.key))) {
        waiting.splice(waiting.indexOf(w), 1)
        w.drop()
      }
    },
    /** 重新解释。新的做好以前不动旧的，返回换回旧的那份的函数。没有做成就抛出原因，还看旧的 */
    async redo(key: string, prepare: Prepare): Promise<() => Promise<void>> {
      let back: (() => Promise<void>) | null = null
      asked.add(key)
      await make(key, prepare, { fresh: true }, (f) => {
        back = f
      })
      if (back) return back
      const code = asking.getState()[key]?.code ?? 'unknown'
      set(key, null)
      throw new Error(code)
    },
    /** 补查缺的词。只有译文的，整句重新问 */
    async complete(key: string, prepare: Prepare, row: ExplainRow | undefined): Promise<void> {
      if (underway.has(key)) return
      if (!row?.words.length) return void (await this.redo(key, prepare))
      set(key, { state: 'ask', since: now(), redo: true })
      const work = prepare().then(async (job) => {
        for (const filled of job ? await fillWords({ ask: askFor(job) }, job, [row], 'now') : []) await save(filled)
        return null
      })
      underway.set(key, work)
      await work.finally(() => {
        underway.delete(key)
        set(key, null)
      })
    },
    /** 说它没有做成 */
    fail: (key: string, code: string) => set(key, { state: 'failed', code, part: undefined }),
    /** 看过了，或者原因已经没有了 */
    forgive(which: (code: string, key: string) => boolean): void {
      for (const [key, a] of Object.entries(asking.getState())) if (a.state === 'failed' && which(a.code ?? '', key)) set(key, null)
    },
  }
}
export type Explainer = ReturnType<typeof createExplainer>
