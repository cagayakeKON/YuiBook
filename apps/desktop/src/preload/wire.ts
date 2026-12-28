import { ipcRenderer } from 'electron'

/** 主进程只回答成了没有和一个短的原因 */
export async function call(kind: string, name: string, input?: unknown): Promise<unknown> {
  const reply = (await ipcRenderer.invoke(`yuibook:${kind}:${name}`, input)) as { ok: true; value: unknown } | { ok: false; code: string }
  if (!reply.ok) throw new Error(reply.code)
  return reply.value
}
export function listen(name: string, fn: (value: unknown) => void): () => void {
  const receive = (_: unknown, value: unknown) => fn(value)
  ipcRenderer.on(`yuibook:event:${name}`, receive)
  return () => void ipcRenderer.off(`yuibook:event:${name}`, receive)
}
