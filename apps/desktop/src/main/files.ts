import { randomUUID } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { basename, extname, win32 } from 'node:path'
import { DESKTOP_CHUNK, type DesktopFile } from './shared.ts'

const KINDS = { '.epub': 'book', '.pdf': 'book', '.txt': 'book', '.mp3': 'audio', '.m4a': 'audio', '.m4b': 'audio', '.lrc': 'lyrics' } as const
export const EXTENSIONS = Object.keys(KINDS).map((k) => k.slice(1))
const kindOf = (path: string): 'book' | 'audio' | 'lyrics' | null => KINDS[extname(path).toLowerCase() as keyof typeof KINDS] ?? null

/** 要打开的画面。只有这几个，写在任务栏的跳转列表里 */
export const PLACES = ['shelf', 'favorites', 'lookup', 'settings', 'jobs', 'import'] as const
export type Place = (typeof PLACES)[number]
export interface Launch {
  files: string[]
  go: Place | null
}

/**
 * 从启动参数里认出文件和要打开的画面。只收本机的完整路径，或者相对于启动目录的名字：
 * 网址、设备路径和别的开关都不算文件。以横线开头的文件名，资源管理器给的是完整路径，命令行里要写在 -- 后面。
 */
export function readLaunch(argv: readonly string[], cwd: string): Launch {
  const files: string[] = []
  let go: Place | null = null
  let only = false
  for (const arg of argv) {
    if (!only && arg === '--') {
      only = true
      continue
    }
    const place = !only && /^--yuibook=(\w+)$/.exec(arg)?.[1]
    if (place && (PLACES as readonly string[]).includes(place)) {
      go = place as Place
      continue
    }
    if (!only && arg.startsWith('-')) continue
    const path = localPath(arg, cwd)
    if (path && kindOf(path)) files.push(path)
  }
  return { files, go }
}
export function localPath(text: string, cwd: string): string | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: 路径里不该有控制字符
  if (!text || text.length > 32_000 || /[\u0000-\u001f]/.test(text)) return null
  // C: 以外带冒号的是网址或附加数据流，\\?\ 和 \\.\ 是设备
  if (/^\\\\[?.]\\/.test(text) || /^\/\//.test(text) || /:/.test(text.replace(/^[a-z]:[\\/]/i, ''))) return null
  const full = win32.isAbsolute(text) ? win32.normalize(text) : win32.isAbsolute(cwd) ? win32.resolve(cwd, text) : null
  return full && /^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+\\)/i.test(full) ? full : null
}

/**
 * 用户选中、双击或拖进来的文件。网页只拿到一次性的记号和文件名，读的时候一段一段要。
 * 记号对应的是已经打开的文件，路径后来被换成别的也读不到。
 */
export function createFiles(tell: () => void) {
  const queue: string[] = []
  const open = new Map<string, { file: number; size: number }>()
  function close(handle: string) {
    const it = open.get(handle)
    open.delete(handle)
    if (it) closeSync(it.file)
  }
  return {
    /** 排队，一个一个给。同时选了几个，也不会互相顶掉 */
    add(paths: readonly string[]): number {
      const good = paths.flatMap((path) => localPath(path, '') ?? []).filter((path) => kindOf(path))
      queue.push(...good.slice(0, 50))
      if (good.length) tell()
      return good.length
    },
    pending: () => queue.length,
    next(): DesktopFile | null {
      const path = queue.shift()
      if (!path) return null
      const name = basename(path)
      try {
        const file = openSync(path, 'r')
        const stat = fstatSync(file)
        if (!stat.isFile() || !stat.size) {
          closeSync(file)
          return { error: 'unreadable', name }
        }
        const handle = randomUUID()
        open.set(handle, { file, size: stat.size })
        return { handle, name, size: stat.size, kind: kindOf(path) as 'book' | 'audio' | 'lyrics' }
      } catch {
        return { error: 'unreadable', name }
      }
    },
    read(handle: string, offset: number, length: number): Uint8Array<ArrayBuffer> {
      const it = open.get(handle)
      if (!it || length > DESKTOP_CHUNK) throw new Error('files.handle')
      const bytes = new Uint8Array(Math.max(0, Math.min(length, it.size - offset)))
      let got = 0
      while (got < bytes.length) {
        const n = readSync(it.file, bytes, got, bytes.length - got, offset + got)
        if (!n) throw new Error('files.changed')
        got += n
      }
      return bytes
    },
    close,
    /** 取消、换账号和重新打开页面：给出去的记号全部作废。还没有看过的留在队里 */
    revoke() {
      for (const handle of [...open.keys()]) close(handle)
    },
    opened: () => open.size,
  }
}
export type Files = ReturnType<typeof createFiles>
