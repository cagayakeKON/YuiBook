import Dexie, { type Table } from 'dexie'
import type { AnswerRow, ExplainRow } from '../explains/row.ts'
import type { SoundRow } from '../sounds/row.ts'

/** 存内容的数据库。后台线程里也要打开同一个 */
export const CONTENT_DB = 'yuibook-content'

export interface StoredFile {
  path: string
  data: unknown
  type?: string
}
/** 朗读的说明和文件放在同一个数据库里，才能一起写：要么都在，要么都不在 */
export class Files extends Dexie {
  files!: Table<StoredFile, string>
  sounds!: Table<SoundRow, string>
  explains!: Table<ExplainRow, string>
  answers!: Table<AnswerRow, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ files: 'path' })
    this.version(2).stores({ files: 'path', sounds: 'key, file' })
    this.version(3).stores({ files: 'path', sounds: 'key, file', explains: 'key, madeAt', answers: 'key' })
  }
}
