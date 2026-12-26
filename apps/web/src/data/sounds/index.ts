import { liveQuery } from 'dexie'
import { background } from '../../errors.ts'
import { cloud } from '../content/cloud.ts'
import { Files } from '../content/files.ts'
import { syncLater, watchFailed } from '../notices.ts'
import { BYTES_PER_SECOND, type SoundRow } from './row.ts'

export { BYTES_PER_SECOND, type SoundRow } from './row.ts'

const TYPE = 'audio/mpeg'
type Audio = Uint8Array<ArrayBuffer> | Blob
/** 句子的钥匙都以 s/书/声音/ 开头，单词的以 w/ 开头 */
export const SENTENCES = 's/'
export const WORDS = 'w/'

/** 一本书，或者所有的单词，存了多少 */
export interface Stored {
  /** null 是单词 */
  bookId: string | null
  count: number
  bytes: number
  cost: number
}
export interface SoundTable {
  get(key: string): Promise<SoundRow | undefined>
  /** 钥匙以这几个字开头的 */
  under(prefix: string): Promise<SoundRow[]>
  /** 和它在同一个文件里的 */
  inFile(file: string): Promise<SoundRow[]>
  /** 每次变了都告诉现在有哪些钥匙，别的标签页里变的也算 */
  watch(prefix: string, listener: (keys: string[]) => void): () => void
  /** 存过没有，一个也算 */
  any(): Promise<boolean>
  /** 声音和说明一起存。返回换回原来那一份的函数 */
  put(row: SoundRow, mp3: Uint8Array<ArrayBuffer>, mimeType?: string): Promise<() => Promise<void>>
  /** 整章音频一次写入单份文件并批量更新句子索引，保留真实 MIME，仅在事务提交后清理孤立旧文件 */
  putChapter(file: string, mimeType: string, data: Uint8Array<ArrayBuffer> | Blob, rows: readonly SoundRow[]): Promise<void>
  change(key: string, change: (row: SoundRow) => Partial<SoundRow>): Promise<void>
  sound(file: string): Promise<Blob | null>
  /** 没有字的句子也记一行，不存声音，这样数得清一章做完没有 */
  markQuiet(rows: readonly Pick<SoundRow, 'key' | 'lang' | 'voice' | 'text'>[]): Promise<void>
  /** 把这几句按顺序接成一个文件，再删掉一句句的 */
  join(keys: readonly string[], file: string): Promise<void>
  remove(prefix: string): Promise<void>
  sizes(): Promise<Stored[]>
}

export function createSoundTable(name: string): SoundTable {
  const db = new Files(name)
  // 本机生成的存成 ArrayBuffer，别的设备传来的整章可能是 Blob。
  const read = async (file: string): Promise<Audio | null> => {
    const data = (await db.files.get(file))?.data
    return data instanceof Blob ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null
  }
  const drop = async (files: Iterable<string>) => {
    for (const file of new Set(files)) if (!(await db.sounds.where('file').equals(file).count())) await db.files.delete(file)
  }
  const save = (file: string, mp3: Audio, mimeType = TYPE) => db.files.put({ path: file, data: mp3 instanceof Blob ? mp3 : mp3.slice().buffer, type: mimeType })
  return {
    get: (key) => db.sounds.get(key),
    under: (prefix) => db.sounds.where('key').startsWith(prefix).toArray(),
    inFile: (file) => db.sounds.where('file').equals(file).toArray(),
    watch(prefix, listener) {
      const { unsubscribe } = liveQuery(() => db.sounds.where('key').startsWith(prefix).primaryKeys()).subscribe({ next: listener, error: watchFailed })
      return unsubscribe
    },
    any: async () => (await db.sounds.limit(1).count()) > 0,
    put: (row, mp3, mimeType = TYPE) =>
      db.transaction('rw', db.files, db.sounds, async () => {
        const old = await db.sounds.get(row.key)
        // 旧的那一份先拿在手上，撤销时还能放回去
        const before = old && (await read(old.file))
        await save(row.file, mp3, mimeType)
        await db.sounds.put(row)
        if (old) await drop([old.file])
        return () =>
          db.transaction('rw', db.files, db.sounds, async () => {
            const now = await db.sounds.get(row.key)
            if (now?.file !== row.file) return
            if (old && before) {
              if (!(await db.files.get(old.file))) await save(old.file, before)
              await db.sounds.put(old)
            } else await db.sounds.delete(row.key)
            await drop([row.file])
          })
      }),
    putChapter: (file, mimeType, data, rows) =>
      db.transaction('rw', db.files, db.sounds, async () => {
        if (!file || !rows.length) throw new Error('speech.bad')
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i]
          if (!r || r.file !== file || r.from < 0 || r.to <= r.from) throw new Error('speech.bad')
          if (i > 0 && r.from < (rows[i - 1]?.from ?? 0)) throw new Error('speech.bad')
        }
        const existing = await db.sounds.bulkGet(rows.map((r) => r.key))
        const oldFiles = existing.flatMap((e) => (e?.file && e.file !== file ? [e.file] : []))
        await save(file, data, mimeType || TYPE)
        await db.sounds.bulkPut([...rows])
        if (oldFiles.length) await drop(oldFiles)
      }),
    change: (key, change) =>
      db.transaction('rw', db.sounds, async () => {
        const row = await db.sounds.get(key)
        if (row) await db.sounds.put({ ...row, ...change(row) })
      }),
    async sound(file) {
      let row = await db.files.get(file)
      // 别的设备念的，说明先到，声音听的时候才拿
      if (!row) {
        await cloud.need([file])
        row = await db.files.get(file)
      }
      if (!row) return null
      const data = row.data instanceof Blob ? row.data : row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : null
      return data && new Blob([data], { type: row.type || TYPE })
    },
    async markQuiet(rows) {
      await db.sounds.bulkPut(rows.map((r) => ({ ...r, model: '', file: '', from: 0, to: 0, input: 0, output: 0, cost: 0, uses: 0, madeAt: 0 })))
    },
    async join(keys, file) {
      const all = (await db.sounds.bulkGet([...keys])).flatMap((r) => (r?.file ? [r.file] : []))
      // 下载失败时只能拼接本机有的句子，未拿到的仍保留原文件引用。
      await background(() => cloud.need([...new Set(all)]), syncLater)
      await db.transaction('rw', db.files, db.sounds, async () => {
        const rows = (await db.sounds.bulkGet([...keys])).filter((r) => r !== undefined).filter((r) => r.file)
        // 已经在同一个文件里了
        if (rows.length < 2 || new Set(rows.map((r) => r.file)).size < 2) return
        const parts: Audio[] = []
        const moved: SoundRow[] = []
        const open = new Map<string, Audio | null>()
        let at = 0
        for (const row of rows) {
          if (!open.has(row.file)) open.set(row.file, await read(row.file))
          const source = open.get(row.file)
          if (!source) continue
          const from = Math.round(row.from * BYTES_PER_SECOND)
          const to = Math.round(row.to * BYTES_PER_SECOND)
          const part = source instanceof Blob ? source.slice(from, to) : source.subarray(from, to)
          const size = part instanceof Blob ? part.size : part.length
          if (!size) continue
          moved.push({ ...row, file, from: at / BYTES_PER_SECOND, to: (at + size) / BYTES_PER_SECOND })
          parts.push(part)
          at += size
        }
        if (parts.length < 2) return
        if (parts.every((part): part is Uint8Array<ArrayBuffer> => !(part instanceof Blob))) {
          const whole = new Uint8Array(at)
          let offset = 0
          for (const part of parts) {
            whole.set(part, offset)
            offset += part.length
          }
          await save(file, whole)
        } else await save(file, new Blob(parts, { type: TYPE }))
        await db.sounds.bulkPut(moved)
        await drop(rows.map((r) => r.file))
      })
    },
    remove: (prefix) =>
      db.transaction('rw', db.files, db.sounds, async () => {
        const rows = await db.sounds.where('key').startsWith(prefix).toArray()
        await db.sounds.bulkDelete(rows.map((r) => r.key))
        await drop(rows.map((r) => r.file))
      }),
    async sizes() {
      const all = new Map<string | null, Stored>()
      await db.sounds.each(({ key, file, from, to, cost }) => {
        if (!file) return
        const bookId = key.startsWith(SENTENCES) ? (key.split('/')[1] ?? '') : null
        const sum = all.get(bookId) ?? { bookId, count: 0, bytes: 0, cost: 0 }
        all.set(bookId, { bookId, count: sum.count + 1, bytes: sum.bytes + (to - from) * BYTES_PER_SECOND, cost: sum.cost + cost })
      })
      return [...all.values()].sort((a, b) => b.bytes - a.bytes)
    },
  }
}
