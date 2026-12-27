import { z } from 'zod'
import { explainKey, tokenHashPattern } from './ids.ts'
import { epoch, whole } from './sync.ts'

/**
 * 记录以外的东西怎么同步，应用和服务器用同一份格式。两种：
 * 一行一行的（解释、问答、朗读的说明、用量），分成一格一格，用到哪一格才拉哪一格；
 * 文件（书、插图、录音、声音），切成段，按内容的指纹存。
 */

/** 哪一格：一本书的解释、一本书的朗读、单词的朗读、词条和问答、用量 */
export const explainsOf = (bookId: string): string => `explains/${bookId}`
export const soundsOf = (bookId: string): string => `sounds/${bookId}`
export const SHELVES = { words: 'words', answers: 'answers', usage: 'usage' } as const

const shelf = z.string().min(1).max(200)
const key = z.string().min(1).max(600)
const body = z.record(z.string(), z.unknown()).nullable()
/** 一行现在的样子。null 是删掉了 */
export const cloudRow = z.object({ key, seq: whole, body })
export type CloudRow = z.infer<typeof cloudRow>

/** 只核对解释行的归属和版本。允许同一句保留多份分词结果，不依赖正文的上传顺序。 */
export function matchesExplanation(shelf: string, { key, body }: CloudRow): boolean {
  const [book, native, id, textHash, tokenHash, extra] = key.split('/')
  if (!book || !native || !id || !textHash || !tokenHash || extra !== undefined || shelf !== explainsOf(book) || !/^[0-9a-z]+$/.test(textHash) || !tokenHashPattern.test(tokenHash)) return false
  if (!body) return true
  return body.bookId === book && body.native === native && body.sentenceId === id && body.tokenHash === tokenHash && typeof body.text === 'string' && key === explainKey(book, native, { id, text: body.text, tokenHash })
}
/** 从第几号以后拉起 */
export const changedAsk = z.object({ after: z.coerce.number().int().min(0), epoch: epoch.optional() })
export const rowsAsk = changedAsk.extend({ shelf })
/** 第几号以后，哪几格有变化。没有打开过的书先记着，打开时才拉 */
export const shelvesChanged = z.object({ epoch, shelves: z.array(z.string()), seq: whole })
export type ShelvesChanged = z.infer<typeof shelvesChanged>
export const rowsPulled = z.object({ epoch, rows: z.array(cloudRow), seq: whole, more: z.boolean() })
export type RowsPulled = z.infer<typeof rowsPulled>
export const ROWS_COUNT = 200
/** 只接收逐行、有版本依据的写入，旧版 clear=true 将被拒绝。 */
export const eraseBook = z.object({
  epoch,
  book: z
    .string()
    .min(1)
    .max(180)
    .regex(/^[^/]+$/),
  files: whole,
  rows: whole,
})
export const rowsPush = z.object({ epoch, shelf, clear: z.literal(false).default(false), rows: z.array(cloudRow).max(ROWS_COUNT) })
/** rows 是别的设备先改了的，拿回去合并。last 是这一格以前到第几号，from 到 to 是这个账号的 */
export const rowsPushed = z.object({ epoch, deferred: z.array(key).optional(), saved: z.array(z.object({ key, seq: whole })), rows: z.array(cloudRow), last: whole, from: whole, to: whole })
export type RowsPushed = z.infer<typeof rowsPushed>

/** 文件切成多大一段。每段单独传，断了只重传没有的 */
export const PART = 4 * 1024 * 1024
const partHash = z.string().regex(/^[0-9a-f]{64}$/)
const path = z.string().min(1).max(500)
const contents = { size: whole, type: z.string().max(100), parts: z.array(partHash).max(2000) }
/** 云端的一个文件。file 是 null 就是删掉了 */
export const cloudFile = z.object({ path, seq: whole, file: z.object(contents).nullable() })
export type CloudFile = z.infer<typeof cloudFile>
export const filesPulled = z.object({ epoch, files: z.array(cloudFile), seq: whole, more: z.boolean() })
export type FilesPulled = z.infer<typeof filesPulled>
/** seq 是“我看到的是第几号”，和行一样 */
export const fileSave = z.object({ epoch, path, seq: whole, ...contents })
export type FileSave = z.infer<typeof fileSave>
export const fileSaved = z.discriminatedUnion('state', [
  z.object({ state: z.literal('saved'), seq: whole, from: whole }),
  /** 还缺这几段，传好了再交一次 */
  z.object({ state: z.literal('missing'), parts: z.array(partHash) }),
  /** 别的设备先换了，这是那一份 */
  z.object({ state: z.literal('other'), file: cloudFile }),
])
export type FileSaved = z.infer<typeof fileSaved>
export const FILES_COUNT = 500
export const filesDrop = z.object({
  // 旧客户端会把刚拉取的新版本号带到旧删除上。只接受新客户端按原版本核对过的请求。
  protocol: z.literal(2),
  epoch,
  files: z
    .array(z.object({ path, seq: whole }))
    .min(1)
    .max(FILES_COUNT),
})
/** 删掉了的新的号。后来别的设备又换过的不删，不在里面 */
export const filesDropped = z.object({ inUse: z.array(path).optional(), dropped: z.array(z.object({ path, seq: whole })), from: whole, to: whole })
export type FilesDropped = z.infer<typeof filesDropped>
/** 用了多少，最多多少 */
export const cloudSpace = z.object({ used: whole, limit: whole })
export type CloudSpace = z.infer<typeof cloudSpace>

/** 通知里说的：三种各变到第几号了 */
export const rung = z.object({ records: whole, rows: whole, files: whole })
export type Rung = z.infer<typeof rung>

/** 这个文件是哪本书的。单词的声音不属于哪本书 */
export const bookOf = (filePath: string): string | null => (filePath.startsWith('books/') ? (filePath.split('/')[1] ?? null) : null)

/** 段的指纹：服务器和设备算的一样 */
export async function partHashOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
}
