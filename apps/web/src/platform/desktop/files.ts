import { LIMITS } from '@yuibook/importer'
import type { DesktopFile } from '@yuibook/shared/desktop'
import { DESKTOP_CHUNK } from '@yuibook/shared/desktop-names'
import type { IncomingFile } from '../android/openFile.ts'
import { desktop, onDesktop } from './bridge.ts'

const types: Record<string, string> = { epub: 'application/epub+zip', pdf: 'application/pdf', txt: 'text/plain', mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', lrc: 'text/plain' }

/** 资源管理器双击、拖进来和从“打开”里选的，都是主进程给的记号，读的时候一段一段要 */
export function desktopFile(file: DesktopFile): IncomingFile {
  if ('error' in file) return { error: file.error }
  const { handle, kind, name, size } = file
  const close = () => void desktop()?.filesClose({ handle })
  if (kind !== 'audio' && size > LIMITS.file) {
    close()
    return { error: 'tooBig' }
  }
  return {
    kind,
    name,
    close,
    async read(signal) {
      const bridge = desktop()
      if (!bridge) throw new Error('storage.read')
      // 一段一段交给浏览器保管，几个 GB 的录音也不会全部留在内存里
      const parts: Blob[] = []
      for (let offset = 0; offset < size; ) {
        signal.throwIfAborted()
        const part = await bridge.filesRead({ handle, offset, length: DESKTOP_CHUNK })
        if (!part.byteLength) throw new Error('Incomplete file')
        parts.push(new Blob([part]))
        offset += part.byteLength
      }
      signal.throwIfAborted()
      return new File(parts, name, { type: types[name.split('.').pop()?.toLowerCase() ?? ''] ?? '' })
    },
  }
}

/** 主进程那边排着队，来一次通知就全部取过来，由画面一个一个问 */
export function bindDesktopFiles(receive: (file: IncomingFile) => void): () => void {
  let active = true
  let taking = Promise.resolve()
  const take = async () => {
    while (active) {
      const file = await desktop()?.filesNext()
      if (!file) return
      if (active) receive(desktopFile(file))
      else if ('handle' in file) void desktop()?.filesClose({ handle: file.handle })
    }
  }
  const off = onDesktop('files', () => {
    taking = taking.then(take).catch(() => {
      if (active) receive({ error: 'unreadable' })
    })
  })
  return () => {
    active = false
    off()
  }
}
