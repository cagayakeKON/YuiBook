import { z } from 'zod'
import { DESKTOP_CHUNK, DESKTOP_COMMANDS, DESKTOP_SERVICES, type DesktopCallName, type DesktopEventName, type DesktopService, type MINI_CALLS, type QUICK_CALLS } from './desktopNames.ts'

export * from './desktopNames.ts'

/**
 * Windows 桌面版的桥收什么、还什么。网页只用这里的类型，主进程用它核对每一次调用。
 * 名字和版本在 desktopNames.ts。
 */

const space = z.string().regex(/^(?:s[1-9]\d{0,8})?$/)
const server = z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(300)])
const id = z.string().min(1).max(300)
const service = z.enum(DESKTOP_SERVICES)
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const bytes = z.instanceof(Uint8Array).refine((b) => b.byteLength <= DESKTOP_CHUNK, 'size')
const digest = z.string().max(200)
const none = z.undefined()
const job = z.strictObject({ space, jobId: id })
const accelerator = z.string().regex(/^(?:(?:Ctrl|Alt|Shift)\+){1,3}(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/)

const transferJob = z.strictObject({
  space,
  jobId: id,
  bookId: id,
  title: z.string().max(1000),
  server,
  remotePath: z.string().min(1).max(1000),
  handle: id,
  mimeType: z.string().max(200).optional(),
  progressBase: count.optional(),
  bookBytes: count.optional(),
  totalBytes: count,
  parts: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .max(20_000)
    .optional(),
  epoch: z.string().max(200).optional(),
  seq: count.optional(),
  wifiOnly: z.boolean().optional(),
  inputDigest: digest.optional(),
})
const aiItem = z.strictObject({
  itemId: id,
  service,
  operation: z.enum(['chat', 'speech', 'listen']),
  query: z.string().max(4000).optional(),
  contentType: z.string().max(200).optional(),
  body: z.string().max(2_000_000).optional(),
  bodyBase64: z.string().max(8_000_000).optional(),
  stagedBodyHandle: id.optional(),
  isBinary: z.boolean().optional(),
  inputDigest: digest.optional(),
})
const aiBatch = z.strictObject({
  space,
  jobId: id,
  kind: z.enum(['explain', 'speech', 'align']),
  bookId: id,
  title: z.string().max(1000),
  progressBase: count.optional(),
  concurrency: z.number().int().min(1).max(8).optional(),
  inputDigest: digest.optional(),
  items: z.array(aiItem).min(1).max(5000),
})
/** 播放画面。小窗、托盘和任务栏都只看这一份，不另外计时 */
const playing = z.strictObject({
  bookId: z.string().max(300),
  title: z.string().max(1000),
  chapter: z.string().max(1000),
  sentence: z.string().max(8000),
  translation: z.string().max(8000),
  playing: z.boolean(),
  busy: z.boolean(),
  position: z.number().min(0),
  duration: z.number().min(0),
  rate: z.number().min(0.1).max(4),
  loop: z.boolean(),
  gap: z.boolean(),
  previous: z.boolean(),
  next: z.boolean(),
})
/** 任务表的总数。title 是最近做完或停下的那一项 */
const work = z.strictObject({ active: count, done: count, total: count, failed: count, paused: count, title: z.string().max(1000) })
const answer = z.strictObject({ id: z.string().max(300), state: z.enum(['asking', 'done', 'failed']), title: z.string().max(4000), lines: z.array(z.string().max(8000)).max(60), favorite: z.boolean().nullable(), problem: z.string().max(1000) })
const lookup = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1).max(2000) }), z.strictObject({ kind: z.literal('image'), type: z.enum(['image/png', 'image/jpeg']), bytes })])

/** 小窗、托盘、任务栏和系统媒体键发来的指令。真正动手的只有 player.ts */
const command = z.strictObject({ name: z.enum(DESKTOP_COMMANDS), value: z.number().min(0).max(1000).optional() })

/** 名字 → 收什么。没有写在这里的，预加载不暴露，主进程不登记 */
export const desktopInput = {
  /** 这一页在用谁的哪一套存储。换了以后，之前的文件记号和会话全部作废 */
  enter: z.strictObject({ space, server, account: z.string().max(300), servers: z.array(server).max(50) }),
  /** 菜单、托盘和通知跟着界面语言 */
  language: z.strictObject({ language: z.string().max(20) }),
  /** 界面准备好了，可以接收启动时排着的文件和动作 */
  ready: none,

  keyTails: z.strictObject({ space }),
  keySave: z.strictObject({ space, service, secret: z.string().regex(/^[\x21-\x7e]{1,2000}$/) }),
  keyRemove: z.strictObject({ space, service }),
  keyRestore: z.strictObject({ space, service, undo: id }),

  sessionFind: z.strictObject({ server }),
  sessionHold: z.strictObject({ server, account: id, handle: id }),
  sessionBind: z.strictObject({ space, server, account: id, handle: id }),
  sessionDrop: z.strictObject({ server, space: space.optional(), keepBackground: z.boolean() }),
  sessionHas: z.strictObject({ space, server }),

  filesPick: none,
  filesNext: none,
  filesRead: z.strictObject({ handle: id, offset: count, length: z.number().int().min(1).max(DESKTOP_CHUNK) }),
  filesClose: z.strictObject({ handle: id }),
  fileSave: z.strictObject({ name: z.string().min(1).max(300), text: z.string().max(50_000_000) }),

  playing: playing.nullable(),
  work,
  theme: z.strictObject({ mode: z.enum(['system', 'light', 'dark']), background: z.string().regex(/^#[0-9a-f]{6}$/i) }),
  mini: z.strictObject({ open: z.boolean() }),

  storageInfo: none,
  cachePick: none,
  cacheReset: none,
  cacheClear: none,
  cacheReveal: none,
  settingsRead: none,
  settingsWrite: z.strictObject({ quickLookup: z.strictObject({ on: z.boolean(), keys: accelerator }).optional(), notifications: z.boolean().optional() }),

  stageBegin: z.strictObject({ space, area: z.enum(['upload', 'ai']), bookId: z.string().max(300), handle: id, size: count }),
  stageWrite: z.strictObject({ space, session: id, bytes }),
  stageCommit: z.strictObject({ space, session: id }),
  stageAbort: z.strictObject({ space, session: id }),
  transferAdd: transferJob.extend({ direction: z.enum(['download', 'upload']) }),
  transferRead: z.strictObject({ space, bookId: id, handle: id, offset: count, length: z.number().int().min(1).max(DESKTOP_CHUNK) }),
  transferPause: job,
  transferResume: job,
  transferCancel: job,
  transferStatus: job.extend({ recoverDigest: digest.optional() }),
  transferList: z.strictObject({ space, unacked: z.boolean() }),
  transferAck: job,
  aiAdd: aiBatch,
  aiPause: job,
  aiResume: job,
  aiCancel: job,
  aiStatus: job,
  aiList: z.strictObject({ space, unacked: z.boolean() }),
  aiAck: job,
  aiResult: job.extend({ itemId: id }),
  aiDrop: job,
  workPause: z.strictObject({ space }),

  /** 回答退出前的保存。id 和那一次的请求对得上才算数 */
  quitReady: z.strictObject({ id, ok: z.boolean() }),
  updateStatus: none,
  updateCheck: z.strictObject({ manual: z.boolean() }),
  updatePrepare: z.strictObject({ target: id }),
  updateInstall: z.strictObject({ target: id }),
  updateRelease: none,

  lookupTake: none,
  lookupShow: answer.nullable(),
} as const satisfies Record<DesktopCallName, z.ZodType>
export type DesktopCall = DesktopCallName

/** 小窗和快捷查询窗各有一座更窄的桥 */
export const miniInput = { read: none, send: command, close: none, resize: z.strictObject({ height: z.number().int().min(80).max(600) }) } as const satisfies Record<(typeof MINI_CALLS)[number], z.ZodType>
export const quickInput = { read: none, submit: lookup, favorite: none, open: none, close: none, resize: z.strictObject({ height: z.number().int().min(80).max(800) }) } as const satisfies Record<(typeof QUICK_CALLS)[number], z.ZodType>

export interface DesktopInfo {
  version: string
  channel: 'release' | 'test' | 'dev'
  /** 系统能不能加密保存密钥。不能就不存 */
  secure: boolean
}
export type DesktopFile = { handle: string; name: string; size: number; kind: 'book' | 'audio' | 'lyrics' } | { error: 'unreadable' | 'tooBig'; name: string }
export interface DesktopStorage {
  library: number
  cache: number
  cacheDir: string
  custom: boolean
  free: number
}
export interface DesktopSettings {
  quickLookup: { on: boolean; keys: string; problem: '' | 'taken' }
  notifications: boolean
}
export type DesktopWork = z.infer<typeof work>
export type DesktopPlaying = z.infer<typeof playing>
export type DesktopCommand = z.infer<typeof command>
export type DesktopLookup = z.infer<typeof lookup>
export type DesktopAnswer = z.infer<typeof answer>
export type DesktopTransferJob = z.infer<typeof transferJob>
export type DesktopAiBatch = z.infer<typeof aiBatch>
export type DesktopAiItem = z.infer<typeof aiItem>

export interface DesktopTransfer {
  exists: boolean
  jobId: string
  bookId: string
  direction: 'download' | 'upload'
  status: 'pending' | 'running' | 'paused' | 'waiting_network' | 'done' | 'failed' | 'cancelled'
  errorCode: string
  doneBytes: number
  totalBytes: number
  seq: number
  fromSeq: number
  epoch: string
  space: string
  handle: string
  inputDigest: string
  otherJson: string
}
export type DesktopAiState = 'pending' | 'running' | 'waiting_network' | 'paused_user' | 'paused_timeout' | 'done' | 'failed' | 'cancelled'
export interface DesktopAi {
  exists: boolean
  jobId: string
  bookId: string
  kind: 'explain' | 'speech' | 'align'
  status: DesktopAiState
  /** auth balance busy network uncertain storage items */
  errorReason: string
  done: number
  failed: number
  total: number
  space: string
  inputDigest: string
  itemIds: string[]
  sending: number
  waiting: number
  retryAt: number
}
export interface DesktopAiResult {
  ready: boolean
  failed?: boolean
  error?: string
  itemId?: string
  text?: string
  base64?: string
  /** 回答里写的声音格式，和以后用来问实际花费的编号 */
  type?: string
  id?: string
}
export interface DesktopUpdate {
  stage: 'idle' | 'current' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'success' | 'cancelled' | 'blocked' | 'offline' | 'failed' | 'invalid' | 'storage' | 'limited' | 'unsupported'
  current: string
  latest?: string
  target?: string
  notes?: Record<string, string>
  bytes?: number
  total?: number
}

interface Special {
  enter: DesktopInfo
  keyTails: Partial<Record<DesktopService, string>>
  keyRemove: { undo: string }
  sessionFind: { account: string; handle: string } | null
  sessionHas: boolean
  filesPick: boolean
  filesNext: DesktopFile | null
  filesRead: Uint8Array<ArrayBuffer>
  fileSave: boolean
  storageInfo: DesktopStorage
  cachePick: DesktopStorage
  cacheReset: DesktopStorage
  cacheClear: DesktopStorage
  settingsRead: DesktopSettings
  settingsWrite: DesktopSettings
  stageBegin: { session: string }
  stageWrite: { written: number }
  stageCommit: { size: number }
  transferAdd: { jobId: string; handle: string }
  transferRead: { exists: boolean; bytes: Uint8Array<ArrayBuffer>; end: boolean }
  transferStatus: DesktopTransfer | null
  transferList: DesktopTransfer[]
  transferAck: boolean
  aiAdd: { jobId: string; total: number }
  aiStatus: DesktopAi | null
  aiList: DesktopAi[]
  aiAck: boolean
  aiResult: DesktopAiResult
  updateStatus: DesktopUpdate
  updateCheck: DesktopUpdate
  updatePrepare: DesktopUpdate
  updateInstall: DesktopUpdate
  lookupTake: DesktopLookup | null
}
export type DesktopOutput<K extends DesktopCall> = K extends keyof Special ? Special[K] : undefined

/** 主进程告诉界面的事 */
export interface DesktopEvents extends Record<DesktopEventName, unknown> {
  files: null
  command: DesktopCommand
  /** 菜单、任务栏跳转列表和通知要打开的画面 */
  go: { to: 'shelf' | 'favorites' | 'lookup' | 'settings' | 'jobs' }
  transfer: DesktopTransfer
  ai: DesktopAi
  update: DesktopUpdate
  quit: { id: string }
  /** 退出没有成，放开刚才的暂停 */
  stay: null
  resume: null
  lookup: null
  lookupFavorite: { id: string }
  lookupOpen: { id: string }
  mini: { open: boolean }
}

type Arg<T extends z.ZodType> = undefined extends z.input<T> ? [input?: z.input<T>] : [input: z.input<T>]
export type DesktopBridge = { version: number } & { [K in DesktopCall]: (...input: Arg<(typeof desktopInput)[K]>) => Promise<DesktopOutput<K>> } & {
  on<K extends keyof DesktopEvents>(name: K, fn: (value: DesktopEvents[K]) => void): () => void
  /** 从资源管理器拖进来的文件，换成主进程认得的记号 */
  drop(files: File[]): Promise<number>
}
/** 小窗看到的 */
export interface MiniState {
  playing: DesktopPlaying | null
  dark: boolean
  language: string
  text: Record<string, string>
}
export interface QuickState {
  draft: DesktopLookup | null
  answer: DesktopAnswer | null
  dark: boolean
  language: string
  text: Record<string, string>
}
export interface MiniBridge {
  read(): Promise<MiniState>
  send(command: DesktopCommand): Promise<void>
  close(): Promise<void>
  resize(size: { height: number }): Promise<void>
  onChange(fn: (state: MiniState) => void): () => void
}
export interface QuickBridge {
  read(): Promise<QuickState>
  submit(draft: DesktopLookup): Promise<void>
  favorite(): Promise<void>
  open(): Promise<void>
  close(): Promise<void>
  resize(size: { height: number }): Promise<void>
  onChange(fn: (state: QuickState) => void): () => void
}
