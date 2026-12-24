import Dexie, { type Table } from 'dexie'

/** 加一种时，在 jobs.json 里写上名字，在 features/jobs 里配一个图标 */
export type JobKind = 'import' | 'align' | 'speech' | 'explain' | 'upload' | 'download'
export type JobState = 'waiting' | 'running' | 'paused' | 'failed' | 'done'
/** 一件要做很久的事。只记做到哪里，做出来的东西存在各自的地方 */
export interface Job {
  /** 种类和书合起来，同一件事不会排两次 */
  id: string
  kind: JobKind
  bookId: string
  state: JobState
  /** 做好了几份，一共几份 */
  done: number
  total: number
  /** 花了多少美元 */
  cost: number
  /** 为什么停下，写代码，画面上再换成文字 */
  error: string | null
  /** 小的先做 */
  order: number
}
export interface JobTable {
  all(): Promise<Job[]>
  put(job: Job): Promise<void>
  /** 只改这几项，别的标签页同时改的别的项不会被盖掉 */
  change(id: string, part: Partial<Job>): Promise<void>
  remove(id: string): Promise<void>
}

class Jobs extends Dexie {
  jobs!: Table<Job, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ jobs: 'id' })
  }
}
/** 任务表只在这台设备上，不同步 */
export function createJobTable(name: string): JobTable {
  const { jobs } = new Jobs(name)
  return {
    all: () => jobs.toArray(),
    async put(job) {
      await jobs.put(job)
    },
    async change(id, part) {
      await jobs.update(id, part)
    },
    remove: (id) => jobs.delete(id),
  }
}
