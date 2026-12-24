import { type Notice, report } from '../diagnostics.ts'

let operation = 0
type Write = (retry: boolean) => Promise<void>
/** 同一章或同一份录音只弹一次。收齐并发中的结果，补存失败时只保留尚未写好的部分。 */
export function paidWrites(area: 'speech' | 'explain' | 'align') {
  const groups = new Map<string, { writes: Set<Write>; notice: Notice; error: Error }>()
  function check(key: string) {
    const group = groups.get(key)
    if (group) {
      // 弹窗被关掉后，用户再次做同一份内容时还能找回补存入口。
      report(group.notice)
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
        let saving: Promise<void> | undefined
        const flush = async () => {
          for (const next of writes) {
            await next(true)
            writes.delete(next)
          }
          groups.delete(key)
        }
        const retry = () =>
          (saving ??= flush().catch((error) => {
            saving = undefined
            throw error
          }))
        group = { writes, error, notice: { area, code, level: 'critical', operation: ++operation, retry } }
        groups.set(key, group)
      }
      group.writes.add(write)
      report(group.notice)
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
  } catch {
    let saving: Promise<void> | undefined
    const retry = () =>
      (saving ??= write(true).catch((error) => {
        saving = undefined
        throw error
      }))
    report({ area, operation: ++operation, level: area === 'usage' ? 'warning' : 'critical', code: area === 'usage' ? 'storage.usage' : 'storage.answer', retry })
    return false
  }
}
