import type { Job, JobKind } from '../../data/index.ts'

/** 不是这件事自己的毛病：没有网，密钥不能用，额度用完了，云端满了，要重新登录。处理好以后，因为它停下的一起继续 */
export const SHARED = ['offline', 'openrouter.key', 'openrouter.credit', 'deepgram.key', 'deepgram.credit', 'cloud.full', 'cloud.signedOut'] as const
export type Shared = (typeof SHARED)[number]
export const isShared = (code: string | null): code is Shared => SHARED.includes(code as Shared)

/** 各排各的队：在本机算的、花钱的、上传下载的。传录音时照样能对齐 */
export type Lane = 'local' | 'paid' | 'net'
/** 同时做几件。在本机算的每一本要占一百多 MB，多了 iPad 会关掉网页；花钱的一次只做一件 */
const AT_ONCE: Record<Lane, number> = { local: 2, paid: 1, net: 2 }

interface Now {
  /** 这种事排哪一队。还不会做的种类是 undefined */
  lane(kind: JobKind): Lane | undefined
  /** 这个页面正在做的 */
  here: ReadonlySet<string>
  /** 别的标签页正在做的 */
  elsewhere: ReadonlySet<string>
}
/** 现在可以开始做哪几件 */
export function nextJobs(jobs: readonly Job[], { lane, here, elsewhere }: Now): string[] {
  const free = { ...AT_ONCE }
  for (const j of jobs) if (here.has(j.id)) free[lane(j.kind) ?? 'local']--
  return (
    jobs
      // 写着正在做、其实没有人在做的，是上次做到一半就关掉了
      .filter((j) => (j.state === 'waiting' || j.state === 'running') && lane(j.kind) !== undefined && !here.has(j.id) && !elsewhere.has(j.id))
      .sort((a, b) => a.order - b.order)
      .filter((j) => free[lane(j.kind) ?? 'local']-- > 0)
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
