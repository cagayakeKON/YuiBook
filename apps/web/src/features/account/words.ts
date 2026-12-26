import { PASSWORD_MIN } from '@yuibook/shared'
import type { TFunction } from 'i18next'
import { useAccount } from '../../data/account.ts'
import { hostOf } from '../../data/connection.ts'
import { type Trouble, troubleOf } from '../../data/sync/server.ts'
import { attempt } from '../../errors.ts'

/** 服务器说的，加上还没有发出去就看得出来的 */
export type Wrong = Trouble | 'foreign' | 'whole' | 'nowRequired' | 'emailRequired' | 'passwordRequired' | 'email' | 'short' | 'wrongNow'
const SAID = ['nowRequired', 'emailRequired', 'passwordRequired', 'email', 'short', 'wrong', 'wrongNow', 'tooFast', 'link', 'taken', 'signedOut', 'offline', 'timeout', 'proxy', 'protocol', 'foreign', 'whole', 'moved', 'cookies', 'sameHost'] as const
/** from 是链接上写的，或者原来那一台的主机 */
export function whyNot(wrong: Wrong, t: TFunction<'account'>, more: { from?: string; host?: string } = {}): string {
  const known = SAID.find((k) => k === wrong)
  return t(`problem.${known ?? 'broken'}`, { min: PASSWORD_MIN, host: hostOf(useAccount.getState().server), from: '', ...more })
}

/** 有字段提示就交给表单，其余操作由同一个提醒队列说明原因。 */
export async function accountRequest<T>(work: () => Promise<T>, t: TFunction<'account'>, inline?: (text: string) => void) {
  const result = await attempt(work, (error) => ({ area: 'account', code: 'account.failed', level: 'error', ...(inline ? { visible: true } : { message: whyNot(troubleOf(error), t) }) }))
  if (!result.ok && inline) inline(whyNot(troubleOf(result.error), t))
  return result
}
