import { z } from 'zod'

/**
 * 应用和服务器同步记录时用的格式，两边用同一份。
 * 服务器给每个账号的每次修改编一个递增的号，设备只要记住“我同步到第几号”。
 * 服务器不看记录的内容，所以应用加了新的项、新的类别，服务器不用跟着更新。
 */

/** 一条记录最多多少字节。查过的图片缩小以后存在记录里，所以比文字的大得多 */
export const RECORD_MAX = 2_500_000
/** 一次交上去的，最多多少条、多少字节 */
export const PUSH_COUNT = 200
export const PUSH_MAX = 6_000_000

export const bytesOf = (text: string): number => new TextEncoder().encode(text).length

export const whole = z.number().int().min(0)
const key = { collection: z.string().regex(/^[a-z_]{1,40}$/), id: z.string().min(1).max(200) }
/** 一条记录的一个版本。record 是 null 就是删掉了；at 是什么时候改的 */
export const recordChange = z.object({ ...key, seq: whole, at: whole, record: z.record(z.string(), z.unknown()).nullable() })
export type RecordChange = z.infer<typeof recordChange>

/** epoch 是这份数据库的编号。从备份恢复以后会换一个，设备看到不一样就从头比一遍 */
export const epoch = z.string().min(1).max(64)
export const pullAsk = z.object({ after: z.coerce.number().int().min(0), epoch: epoch.optional() })
/** 第几号以后变了什么。seq 是给到了第几号，more 是后面还有 */
export const pulled = z.object({ epoch, changes: z.array(recordChange), seq: whole, more: z.boolean() })
export type Pulled = z.infer<typeof pulled>

/** 交上本机的修改。每条的 seq 是“我看到的是第几号”，没有见过就是 0 */
export const pushAsk = z.object({ epoch, changes: z.array(recordChange).min(1).max(PUSH_COUNT) })
/**
 * saved 是收下了的，给了新的号。changes 是要拿回去看的服务器那一份：
 * 别的设备先改了的，和时间写到了将来、被改过来的。from 到 to 是这一次编的号。
 */
export const pushed = z.object({ epoch, saved: z.array(z.object({ ...key, seq: whole })), changes: z.array(recordChange), from: whole, to: whole })
export type Pushed = z.infer<typeof pushed>

const TIMES = ['updatedAt', 'createdAt', 'addedAt', 'removedAt', 'readAt', 'openedAt', 'lookedAt', 'notedAt']
/** 快这么一点不算 */
const AHEAD = 60_000
/** 设备的时间比服务器还晚，就按服务器的算。不然那台设备写的永远显得最新 */
export const notAhead = (at: number, now: number): number => (at > now + AHEAD ? now : at)
export function withoutFuture<R extends Readonly<Record<string, unknown>>>(record: R, now: number): R {
  const late = TIMES.filter((k) => typeof record[k] === 'number' && notAhead(record[k], now) !== record[k])
  return late.length ? { ...record, ...Object.fromEntries(late.map((k) => [k, now])) } : record
}
