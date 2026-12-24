import type { Notice } from '../diagnostics.ts'
import { handleFailure } from '../errors.ts'

let operation = 0
type Write = (retry: boolean) => Promise<void>

/** 只有确实不存在才可以重新付费。读失败交给任务或当前画面处理，不在这里重复提示。 */
export async function readPaid<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (cause) {
    if (cause instanceof Error && (cause.message === 'offline' || cause.message.startsWith('cloud.') || cause.message.startsWith('storage.'))) throw cause
    throw new Error('storage.cache', { cause })
  }
}

/** 同时按几次补存也只写一次，补存仍失败时允许再试。 */
function retryOnce(save: () => Promise<void>) {
  let saving: Promise<void> | undefined
  return () =>
    (saving ??= save().catch((error) => {
      saving = undefined
      throw error
    }))
}
/** 同一章或同一份录音只弹一次。收齐并发中的结果，补存失败时只保留尚未写好的部分。 */
export function paidWrites(area: 'speech' | 'explain' | 'align') {
  const groups = new Map<string, { writes: Set<Write>; notice: Notice; error: Error }>()
  function check(key: string) {
    const group = groups.get(key)
    if (group) {
      // 弹窗被关掉后，用户再次做同一份内容时还能找回补存入口。
      handleFailure(group.error, group.notice)
      throw group.error
    }
  }
  async function save(key: string, write: Write, code: 'storage.paid' | 'storage.answer' = 'storage.paid') {
    try {
      await write(false)
    } catch (cause) {
      let group = groups.get(key)
      if (!group) {
        const error = new Error('storage.paid', { cause })
        const original = cause as { name?: string; inner?: { name?: string } } | null
        if (original?.name === 'QuotaExceededError' || original?.inner?.name === 'QuotaExceededError') error.name = 'QuotaExceededError'
        const writes = new Set<Write>()
        const retry = retryOnce(async () => {
          for (const next of writes) {
            await next(true)
            writes.delete(next)
          }
          groups.delete(key)
        })
        group = { writes, error, notice: { area, code, level: 'critical', operation: ++operation, retry } }
        groups.set(key, group)
      }
      group.writes.add(write)
      handleFailure(group.error, group.notice)
      throw group.error
    }
  }
  return { save, check, blocked: (key: string) => groups.has(key), pending: () => groups.size > 0 }
}

/** 单句和整章共用，避免其中一方重发另一方已经付费的请求。 */
export const explanationWrites = paidWrites('explain')

/** 请求已经付费。失败时保留本次结果，只允许重试本机写入。连按重试也只写一次。 */
export async function saveLocally(area: 'lookup' | 'usage', write: Write): Promise<boolean> {
  try {
    await write(false)
    return true
  } catch (error) {
    const retry = retryOnce(() => write(true))
    handleFailure(error, { area, operation: ++operation, level: area === 'usage' ? 'warning' : 'critical', code: area === 'usage' ? 'storage.usage' : 'storage.answer', retry })
    return false
  }
}
