import { ipcMain, type WebContents, type WebFrameMain } from 'electron'
import type { z } from 'zod'
import { DESKTOP_ORIGIN } from './shared.ts'

/** 三种窗口各有一座桥，互相调不到 */
export type Kind = 'app' | 'mini' | 'quick'
export const PAGES: Record<Kind, (path: string) => boolean> = {
  app: (path) => path !== '/mini.html' && path !== '/quick.html',
  mini: (path) => path === '/mini.html',
  quick: (path) => path === '/quick.html',
}
const owners = new Map<number, Kind>()
export function own(contents: WebContents, kind: Kind): void {
  const { id } = contents
  owners.set(id, kind)
  contents.once('destroyed', () => owners.delete(id))
}
interface From {
  sender: Pick<WebContents, 'id' | 'mainFrame' | 'isDestroyed'>
  senderFrame: Pick<WebFrameMain, 'origin' | 'url' | 'parent' | 'routingId' | 'processId'> | null
}
/** 只认我们自己开的窗口、最外层的那一页、准确的来源。嵌进来的页面和别的网址一律不收 */
export function allowed({ sender, senderFrame: frame }: From, kind: Kind, kinds: ReadonlyMap<number, Kind> = owners): boolean {
  if (!frame || frame.parent || sender.isDestroyed() || kinds.get(sender.id) !== kind) return false
  const main = sender.mainFrame
  if (!main || main.routingId !== frame.routingId || main.processId !== frame.processId) return false
  return frame.origin === DESKTOP_ORIGIN && URL.canParse(frame.url) && new URL(frame.url).origin === DESKTOP_ORIGIN && PAGES[kind](new URL(frame.url).pathname)
}

export type Reply = { ok: true; value: unknown } | { ok: false; code: string }
/** 给网页的只有一个短的原因，路径和密钥不会跟着错误漏出去 */
export const reasonOf = (error: unknown): string => {
  const said = error instanceof Error ? error.message : ''
  if (/^[a-z]+(?:\.[a-zA-Z]+)+$/.test(said)) return said
  const code = (error as NodeJS.ErrnoException | null)?.code
  return code === 'ENOSPC' || code === 'EDQUOT' ? 'storage.full' : code === 'ENOENT' ? 'files.missing' : 'desktop.failed'
}
type Handlers<T extends Record<string, z.ZodType>> = { [K in keyof T]: (input: z.output<T[K]>) => unknown }
/** 每个名字一条线。先核对是谁，再核对内容，两样都对才做 */
export function answer<T extends Record<string, z.ZodType>>(kind: Kind, input: T, handlers: Handlers<T>, failed: (name: string, code: string) => void): void {
  for (const name of Object.keys(input)) {
    ipcMain.handle(`yuibook:${kind}:${name}`, async (event, value: unknown): Promise<Reply> => {
      if (!allowed(event, kind)) return { ok: false, code: 'desktop.sender' }
      const read = (input[name] as z.ZodType).safeParse(value)
      if (!read.success) return { ok: false, code: 'desktop.input' }
      try {
        return { ok: true, value: await (handlers[name] as (input: unknown) => unknown)(read.data) }
      } catch (error) {
        const code = reasonOf(error)
        failed(name, code)
        return { ok: false, code }
      }
    })
  }
}
