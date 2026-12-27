import Dexie, { type Table } from 'dexie'

/** 加一种时，在 jobs.json 里写上名字，在 features/jobs 里配一个图标 */
export type JobKind = 'import' | 'align' | 'speech' | 'explain' | 'upload' | 'download'
export type JobState = 'waiting' | 'running' | 'paused' | 'failed' | 'done'
/** 只记录进度，不用来决定是否重发请求。原生返回的是请求数，解释的一次请求包含多句。 */
export interface Activity {
  stage: 'checking' | 'queued' | 'network' | 'retry' | 'timeout' | 'cut' | 'stage' | 'recognize' | 'receive' | 'match' | 'assist' | 'timing' | 'review' | 'save' | 'names' | 'explain' | 'speech' | 'join' | 'tokenize' | 'pictures' | 'prepareUpload' | 'upload' | 'download' | 'verify'
  /** 当前处理的章节或录音段（从 1 开始），与已完成数量分开 */
  index?: number
  /** 本步骤的工作量（本机暂存、插图、最终复核或原生解释批次） */
  units?: { done: number; total: number }
  alignment?: { heard: number; pieces: number; written: number; chapters: number }
  sending?: number
  waiting?: number
  retryAt?: number
  failed?: number
}
/** 一件要做很久的事。只记做到哪里，做出来的东西存在各自的地方 */
export interface Job {
  /** 种类和书合起来，同一件事不会排两次 */
  id: string
  kind: JobKind
  bookId: string
  state: JobState
  activity?: Activity
  /** 做好了几份，一共几份 */
  done: number
  total: number
  /** 花了多少美元 */
  cost: number
  /** 为什么停下，写代码，画面上再换成文字 */
  error: string | null
  /** 小的先做 */
  order: number
  /** 本次付费任务的运行许可。旧版本的任务没有。 */
  permit?: string
  /** 只在这次对齐中授权把疑难片段交给判断模型。未记录即未授权。 */
  alignAssist?: boolean
  /** 对齐只针对用户确认的这份录音，换录音不沿用授权。 */
  alignAudioId?: string
}
export interface JobTable {
  all(): Promise<Job[]>
  put(job: Job): Promise<void>
  /** 只改这几项，别的标签页同时改的别的项不会被盖掉 */
  change(id: string, part: Partial<Job>): Promise<void>
  remove(id: string): Promise<void>
  /** 与任务表分开存。暂停时同步撤销，即使任务表写入失败，下次也不会自动继续付费。 */
  allow(): string | undefined
  check(permit: string): 'run' | 'pause' | 'cancel'
  stop(permit: string, cancel: boolean): void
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
  const key = (permit: string) => `${name}.paid.${permit}`
  return {
    all: () => jobs.toArray(),
    async put(job) {
      await jobs.put(job)
    },
    async change(id, part) {
      await jobs.update(id, part)
    },
    remove: (id) => jobs.delete(id),
    allow() {
      if (!globalThis.localStorage && typeof window === 'undefined') return undefined
      const permit = crypto.randomUUID()
      localStorage.setItem(key(permit), '1')
      return permit
    },
    check(permit) {
      const marker = localStorage.getItem(key(permit))
      return marker === '1' ? 'run' : marker === 'x' ? 'cancel' : 'pause'
    },
    stop(permit, cancel) {
      if (cancel) localStorage.setItem(key(permit), 'x')
      else localStorage.removeItem(key(permit))
    },
  }
}
