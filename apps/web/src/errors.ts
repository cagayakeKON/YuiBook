import { diagnostics, type Notice, report } from './diagnostics.ts'

type Work<T> = PromiseLike<T> | (() => T | PromiseLike<T>)
export type Failure = Notice | ((error: unknown) => Notice)
type Result<T> = { ok: true; value: T } | { ok: false; error: unknown }

/** 局部需要复位状态、回滚或继续抛出时，仍走同一处去重和提示。 */
export function handleFailure(error: unknown, failure: Failure): void {
  const notice = typeof failure === 'function' ? failure(error) : failure
  // confirmed 拒绝切换时，原写入提示负责重试。
  if (error instanceof Error && error.message === 'storage.unsaved' && diagnostics.notices.getState().some((n) => n.level === 'critical' && n.code === 'storage.write')) return
  report(notice, error)
}

/** 只包住可能失败的操作。调用方决定成功后的界面，失败不会混入正常的空值。 */
export async function attempt<T>(work: Work<T>, failure: Failure): Promise<Result<T>> {
  try {
    const value = await (typeof work === 'function' ? work() : work)
    return { ok: true, value }
  } catch (error) {
    handleFailure(error, failure)
    return { ok: false, error }
  }
}

/** 不需要返回值。页面没有给出失败信号时，进入统一提醒队列。 */
export async function background(work: Work<unknown>, failure: Failure): Promise<void> {
  await attempt(work, failure)
}

/** 仅用于有明确替代值的可选步骤。默认记日志，严重错误仍需处理。 */
export async function fallback<T, F>(work: Work<T>, value: F, notice: Notice): Promise<T | F> {
  const result = await attempt(work, { recovering: notice.level !== 'critical', ...notice })
  return result.ok ? result.value : value
}
