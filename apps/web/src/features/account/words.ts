import { PASSWORD_MIN } from '@yuibook/shared'
import type { TFunction } from 'i18next'
import type { Trouble } from '../../data/sync/server.ts'

/** 服务器说的，加上还没有发出去就看得出来的 */
export type Wrong = Trouble | 'email' | 'short' | 'wrongNow'
const SAID = ['email', 'short', 'wrong', 'wrongNow', 'tooFast', 'link', 'taken', 'signedOut', 'offline', 'timeout', 'proxy', 'protocol'] as const
export function whyNot(wrong: Wrong, t: TFunction<'account'>): string {
  const known = SAID.find((k) => k === wrong)
  return t(`problem.${known ?? 'broken'}`, { min: PASSWORD_MIN })
}
