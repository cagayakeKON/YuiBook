import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { replace, writeWhole } from '../main/disk.ts'
import { folderOf, keyOf } from './store.ts'

/** 有这个文件的文件夹才是我们自己的，清理只在它里面做 */
export const CACHE_MARK = '.yuibook-cache'
export function markCache(root: string): void {
  if (!existsSync(join(root, CACHE_MARK))) writeWhole(join(root, CACHE_MARK), 'YuiBook')
}
const filesIn = (root: string): string[] =>
  existsSync(join(root, CACHE_MARK))
    ? readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && e.name !== CACHE_MARK)
        .map((e) => join(e.parentPath, e.name))
    : []

/** 缓存里只有还能重新得到的东西：分片、上传用的副本、安装包。书和付过钱的结果都不在这里 */
export function measure(root: string, needed: ReadonlySet<string>): { bytes: number; needed: number } {
  let [bytes, kept] = [0, 0]
  for (const file of filesIn(root)) {
    const { size } = statSync(file)
    bytes += size
    if ([...needed].some((one) => file === one || file.startsWith(one + sep))) kept += size
  }
  return { bytes, needed: kept }
}
export function clear(root: string, needed: ReadonlySet<string>): void {
  for (const file of filesIn(root)) if (![...needed].some((one) => file === one || file.startsWith(one + sep))) rmSync(file, { force: true })
}

/** 网页把大文件一段一段交过来，都到齐、大小对得上才算数 */
export function createStage(cache: () => string) {
  const open = new Map<string, { space: string; path: string; target: string; size: number; written: number }>()
  const place = (space: string, area: 'upload' | 'ai', bookId: string, handle: string) => join(cache(), folderOf(space), area === 'ai' ? 'ai' : 'books', ...(area === 'ai' ? [] : [keyOf(bookId)]), keyOf(handle))
  const mine = (space: string, session: string) => {
    const it = open.get(session)
    if (it?.space !== space) throw new Error('files.session')
    return it
  }
  const abort = (session: string) => {
    const it = open.get(session)
    open.delete(session)
    if (it) rmSync(it.path, { force: true })
  }
  return {
    place,
    begin({ space, area, bookId, handle, size }: { space: string; area: 'upload' | 'ai'; bookId: string; handle: string; size: number }) {
      const target = place(space, area, bookId, handle)
      const session = randomUUID()
      const path = `${target}.${session}.part`
      markCache(cache())
      mkdirSync(join(target, '..'), { recursive: true })
      writeWhole(path, '')
      open.set(session, { space, path, target, size, written: 0 })
      return { session }
    },
    write(space: string, session: string, bytes: Uint8Array) {
      const it = mine(space, session)
      if (it.written + bytes.byteLength > it.size) {
        abort(session)
        throw new Error('files.size')
      }
      try {
        appendFileSync(it.path, bytes)
      } catch (error) {
        abort(session)
        throw error
      }
      it.written += bytes.byteLength
      return { written: it.written }
    },
    commit(space: string, session: string) {
      const it = mine(space, session)
      if (it.written !== it.size || statSync(it.path).size !== it.size) {
        abort(session)
        throw new Error('files.size')
      }
      replace(it.path, it.target)
      open.delete(session)
      return { size: it.size }
    },
    abort(space: string, session: string) {
      if (open.get(session)?.space === space) abort(session)
    },
    /** 换账号、页面重开：没有交完的都不要了 */
    reset() {
      for (const session of [...open.keys()]) abort(session)
    },
    parts: (): string[] => [...open.values()].map((o) => o.path),
  }
}
