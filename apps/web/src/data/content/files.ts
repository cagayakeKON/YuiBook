import Dexie, { type Table } from 'dexie'
import type { AnswerRow, ExplainRow } from '../explains/row.ts'
import type { SoundRow } from '../sounds/row.ts'
import { nameHere } from '../space.ts'
import { rememberUnsent, type Unsent } from '../unsent.ts'

/** 存内容的数据库。后台线程里也要打开同一个 */
export const CONTENT_DB = nameHere('yuibook-content')

export interface StoredFile {
  path: string
  data: unknown
  type?: string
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
