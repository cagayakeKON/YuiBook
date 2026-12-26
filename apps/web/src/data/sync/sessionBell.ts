import { type Rung, rung } from '@yuibook/shared'
import { handleFailure } from '../../errors.ts'
import { movedElsewhere, serverHere } from '../space.ts'
import { SESSION_HEADER, sessionFor } from './session.ts'

const PATH = '/api/sync/stream'
// 通知只有三个序号。异常响应一直不换行时，也不能让它占满内存。
const MAX_EVENT = 8192

/** EventSource 加不了兼容会话请求头。服务器只发默认消息和以冒号开头的心跳。 */
async function stream(server: string, session: string, signal: AbortSignal, receive: (data: string) => void) {
  const reply = await fetch(server + PATH, {
    headers: { [SESSION_HEADER]: session, accept: 'text/event-stream' },
    credentials: 'omit',
    mode: 'cors',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (reply.status !== 200 || !reply.body || !/^text\/event-stream(?:\s*;|$)/i.test(reply.headers.get('content-type') ?? '')) return
  const reader = reply.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) return
      const events = (pending + value).split(/\r?\n\r?\n/)
      pending = events.pop() ?? ''
      if (pending.length > MAX_EVENT) return
      for (const event of events) {
        if (event.length > MAX_EVENT || signal.aborted) return
        const lines = event.split(/\r?\n/)
        const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart())
        if (data.length) receive(data.join('\n'))
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/** Cookie 登录保留浏览器的自动重连。手动读流结束时，交回 keepSynced 按原有退避规则重连。 */
export function openBell(onRing: (now: Rung) => void, onEnd: () => void): () => void {
  const server = serverHere()
  const controller = new AbortController()
  let source: EventSource | undefined
  const current = () => !controller.signal.aborted && server === serverHere() && !movedElsewhere()
  const close = () => {
    controller.abort()
    source?.close()
  }
  const end = () => {
    if (!current()) return
    close()
    onEnd()
  }
  const invalid = () => handleFailure(new Error('sync.stream'), { area: 'sync', level: 'warning', code: 'protocol', recovering: true })
  const receive = (data: string) => {
    if (!current()) return close()
    let message: unknown
    try {
      message = JSON.parse(data)
    } catch {
      // 原文可能包含不应写入日志的信息。
      return invalid()
    }
    const parsed = rung.safeParse(message)
    if (parsed.success) onRing(parsed.data)
    else invalid()
  }
  const start = async () => {
    const session = server ? await sessionFor(server) : null
    if (!current()) return
    if (session) {
      await stream(server, session, controller.signal, receive)
      return end()
    }
    source = new EventSource(server + PATH, { withCredentials: !!server })
    source.onmessage = (event) => receive(event.data)
    source.onerror = () => source?.readyState === EventSource.CLOSED && end()
  }
  // 包括读取登录失败、断网和撤销。通知错误不携带任何请求内容。
  void start().catch(end)
  return close
}
