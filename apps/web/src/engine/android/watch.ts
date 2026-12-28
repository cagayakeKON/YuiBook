import { SPACE } from '../../data/index.ts'

/** 事件用于即时更新，启动、回前台和漏事件时主动读。过期的查询不能覆盖新事件或终态。 */
export function watchNative<S extends { exists?: boolean; space?: string; jobId?: string; status?: string }, T>(opts: {
  id: string
  running: () => boolean
  stop: () => Promise<T>
  read: () => Promise<S | null>
  listen: (receive: (snapshot: S) => void) => () => void
  progress: (snapshot: S) => void
  finish: (snapshot: S | null) => Promise<T>
}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let revision = 0
    let closed = false
    let off = () => {}
    const end = (result: () => Promise<T>) => {
      if (closed) return
      closed = true
      clearInterval(timer)
      off()
      globalThis.document?.removeEventListener('visibilitychange', visible)
      result().then(resolve, reject)
    }
    const accept = (snapshot: S | null) => {
      if (closed || (snapshot?.space !== undefined && snapshot.space !== SPACE) || (snapshot?.jobId && snapshot.jobId !== opts.id)) return
      revision++
      if (!opts.running()) return end(opts.stop)
      if (snapshot && snapshot.exists !== false) {
        opts.progress(snapshot)
        if (!['done', 'failed', 'cancelled', 'paused', 'paused_user'].includes(snapshot.status ?? '')) return
      }
      end(() => opts.finish(snapshot))
    }
    const inspect = () => {
      if (closed) return
      if (!opts.running()) return end(opts.stop)
      const before = revision
      void opts
        .read()
        .then((snapshot) => {
          if (before === revision) accept(snapshot)
        })
        .catch((error) => {
          if (before === revision) end(() => Promise.reject(error))
        })
    }
    const visible = () => {
      if (document.visibilityState === 'visible') inspect()
    }
    const timer = setInterval(inspect, 1000)
    globalThis.document?.addEventListener('visibilitychange', visible)
    off = opts.listen(accept)
    if (closed) off()
    else inspect()
  })
}
