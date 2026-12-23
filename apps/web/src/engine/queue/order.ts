import type { Job, JobKind } from '../../data/index.ts'

/** 不是这件事自己的毛病：没有网，密钥不能用，额度用完了。处理好以后，因为它停下的一起继续 */
export const SHARED = ['offline', 'openrouter.key', 'openrouter.credit', 'deepgram.key', 'deepgram.credit'] as const
export type Shared = (typeof SHARED)[number]
export const isShared = (code: string | null): code is Shared => SHARED.includes(code as Shared)

/** 不花钱的同时做几件。每一本要占一百多 MB，多了 iPad 会关掉网页 */
const FREE_AT_ONCE = 2
/** 花钱的一次只做一件 */
const PAID_AT_ONCE = 1

interface Now {
  /** 这种事要不要花钱。还不会做的种类是 undefined */
  paid(kind: JobKind): boolean | undefined
  /** 这个页面正在做的 */
  here: ReadonlySet<string>
  /** 别的标签页正在做的 */
  elsewhere: ReadonlySet<string>
}
/** 现在可以开始做哪几件 */
export function nextJobs(jobs: readonly Job[], { paid, here, elsewhere }: Now): string[] {
  const free = { true: PAID_AT_ONCE, false: FREE_AT_ONCE }
  for (const j of jobs) if (here.has(j.id)) free[`${!!paid(j.kind)}`]--
  return (
    jobs
      // 写着正在做、其实没有人在做的，是上次做到一半就关掉了
      .filter((j) => (j.state === 'waiting' || j.state === 'running') && paid(j.kind) !== undefined && !here.has(j.id) && !elsewhere.has(j.id))
      .sort((a, b) => a.order - b.order)
      .filter((j) => free[`${!!paid(j.kind)}`]-- > 0)
      .map((j) => j.id)
  )
}

/** 0 到 100。做完以前不写 100 */
export const percentDone = ({ state, done, total }: Pick<Job, 'state' | 'done' | 'total'>): number => (state === 'done' ? 100 : total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : 0)

export interface Summary {
  percent: number
  /** 有没做成的，或者因为没有网、没有额度停下的 */
  state: 'running' | 'paused' | 'stopped' | 'done'
  kind: JobKind
}
/** 所有的事合起来说一句，放在入口上。没有事就是 null */
export function summary(jobs: readonly Job[]): Summary | null {
  const [any] = jobs
  if (!any) return null
  const left = jobs.filter((j) => j.state !== 'done')
  const now = left.find((j) => j.state === 'running') ?? left[0]
  if (!now) return { percent: 100, state: 'done', kind: any.kind }
  const state = left.some((j) => j.error) ? 'stopped' : left.every((j) => j.state === 'paused') ? 'paused' : 'running'
  return { percent: Math.floor(left.reduce((sum, j) => sum + percentDone(j), 0) / left.length), state, kind: now.kind }
}
