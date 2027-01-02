import Dexie, { type Table } from 'dexie'
import type { AnswerRow, ExplainRow } from '../explains/row.ts'
import type { SoundRow } from '../sounds/row.ts'
import { nameHere } from '../space.ts'
import { rememberUnsent, type Unsent } from '../unsent.ts'

/** 存内容的数据库。后台线程里也要打开同一个 */
export const CONTENT_DB = nameHere('yuibook-content')

/** WebKit 无痕窗口可能拒绝存 Blob。只有这种情况才改存字节，配额不足不能再把整份录音读进内存。 */
export async function saveBlob<T>(blob: Blob, save: (data: Blob | ArrayBuffer, type: string) => PromiseLike<T>, bytes?: ArrayBuffer): Promise<T> {
  try {
    return await save(blob, blob.type)
  } catch (error) {
    const name = (error as Error)?.name
    if (name !== 'DataCloneError' && name !== 'UnknownError') throw error
    return save(bytes ?? (await blob.arrayBuffer()), blob.type)
  }
}

export interface StoredFile {
  path: string
  data: unknown
  type?: string
}
export function asBlob({ data, type = '' }: Partial<StoredFile> = {}): Blob | null {
  if (data instanceof Blob) return data
  return data instanceof ArrayBuffer ? new Blob([data], { type }) : null
}
/** 看开头几个字节认录音的格式。认不出来是 null */
export async function soundTypeIn(blob: Blob): Promise<string | null> {
  const head = new TextDecoder('latin1').decode(await blob.slice(0, 12).arrayBuffer())
  return head.slice(4, 8) === 'ftyp' ? 'audio/mp4' : head.startsWith('RIFF') ? 'audio/wav' : head.startsWith('OggS') ? 'audio/ogg' : head.startsWith('fLaC') ? 'audio/flac' : null
}
/** 下载了一半的大文件。都齐了再接成一个 */
export interface Piece {
  id: string
  path: string
  n: number
  data: Blob | ArrayBuffer
}
/** 朗读的说明和文件放在同一个数据库里，才能一起写：要么都在，要么都不在 */
export class Files extends Dexie {
  files!: Table<StoredFile, string>
  sounds!: Table<SoundRow, string>
  explains!: Table<ExplainRow, string>
  answers!: Table<AnswerRow, string>
  unsent!: Table<Unsent, string>
  cleanup!: Table<{ bookId: string; removedAt: number }, string>
  pieces!: Table<Piece, string>
  /** 从服务器拿来的用 fromServer 写，不算“还没有交上去” */
  constructor(name: string, { fromServer = false } = {}) {
    super(name)
    this.version(1).stores({ files: 'path' })
    this.version(2).stores({ files: 'path', sounds: 'key, file' })
    this.version(3).stores({ files: 'path', sounds: 'key, file', explains: 'key, madeAt', answers: 'key' })
    this.version(4).stores({ files: 'path', sounds: 'key, file', explains: 'key, madeAt', answers: 'key', unsent: 'id, table', pieces: 'id, path' })
    this.version(5).stores({ cleanup: 'bookId' })
    if (!fromServer) rememberUnsent(this, ['files', 'sounds', 'explains', 'answers'])
  }
}

/** 一次性读取或迁移内容，成功和失败都释放连接。 */
export async function withFiles<T>(run: (db: Files) => Promise<T>): Promise<T> {
  const db = new Files(CONTENT_DB)
  try {
    return await run(db)
  } finally {
    db.close()
  }
}
