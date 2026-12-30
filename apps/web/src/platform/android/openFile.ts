import { LIMITS } from '@yuibook/importer'
import { getCapacitor, isAndroidNative, type ListenerHandle, readNativeContent } from './bridge.ts'

interface FileInfo {
  uri?: string
  name?: string
  type?: string
  size?: number
}
export interface OpenFilePlugin {
  addListener(event: 'fileOpened', receive: (info: FileInfo) => void): ListenerHandle | Promise<ListenerHandle>
}
/** close：读完或者不要了，把拿着的文件放开。安卓不用 */
export type IncomingFile = { error: 'unreadable' | 'tooBig' } | { kind: 'book' | 'audio' | 'lyrics'; name: string; read(signal: AbortSignal): Promise<File>; close?(): void }

const types = { epub: 'application/epub+zip', pdf: 'application/pdf', txt: 'text/plain', m4a: 'audio/mp4', m4b: 'audio/mp4', lrc: 'text/plain' }
function extension(type: string) {
  if (/^application\/(x-)?epub(\+zip)?$/.test(type)) return 'epub'
  if (/^application\/(x-)?pdf$/.test(type)) return 'pdf'
  if (/^(text|application)\/(x-)?lrc$/.test(type)) return 'lrc'
  if (/^audio\/(x-)?m4b$/.test(type)) return 'm4b'
  if (/^audio\/(mp4|(x-)?m4a)$/.test(type)) return 'm4a'
  if (type === 'text/plain') return 'txt'
  return null
}

/** 文档提供方常把 LRC 说成普通文本，把 M4B 说成二进制文件，优先认显示名。 */
export function incomingFile({ uri, name, type, size }: FileInfo): IncomingFile {
  if (!uri?.startsWith('content://')) return { error: 'unreadable' }
  const base = name?.split(/[/\\]/).pop()?.trim() || 'YuiBook'
  const suffix = /\.([^.]+)$/.exec(base)?.[1]?.toLowerCase()
  const ext = suffix ?? extension(type?.split(';')[0]?.toLowerCase() ?? '')
  if (ext !== 'epub' && ext !== 'pdf' && ext !== 'txt' && ext !== 'm4a' && ext !== 'm4b' && ext !== 'lrc') return { error: 'unreadable' }
  const kind = ext === 'epub' || ext === 'pdf' || ext === 'txt' ? 'book' : ext === 'lrc' ? 'lyrics' : 'audio'
  if (kind === 'book' && size !== undefined && size > LIMITS.file) return { error: 'tooBig' }
  const fileName = suffix ? base : `${base}.${ext}`
  return {
    kind,
    name: fileName,
    async read(signal) {
      const blob = await readNativeContent(uri, signal)
      if (size !== undefined && size > 0 && blob.size !== size) throw new Error('Incomplete file')
      return new File([blob], fileName, { type: types[ext] })
    },
  }
}

export function bindFileOpen(receive: (file: IncomingFile) => void): () => void {
  const plugin = isAndroidNative() && getCapacitor()?.Plugins?.OpenFile
  if (!plugin) return () => undefined
  let active = true
  let handle: ListenerHandle | undefined
  // 等本轮挂载完成，避免 StrictMode 的临时监听提前消费冷启动事件。
  queueMicrotask(async () => {
    if (!active) return
    try {
      handle = await plugin.addListener('fileOpened', (info) => {
        if (active) receive(incomingFile(info))
      })
      if (!active) await handle.remove()
    } catch {
      if (active) receive({ error: 'unreadable' })
    }
  })
  return () => {
    active = false
    if (handle) void Promise.resolve(handle.remove()).catch(() => undefined)
  }
}
