import type { TFunction } from 'i18next'

/** 没有做成的几种说法。key 是还没有接上 AI */
export type Trouble = 'key' | 'offline' | 'busy' | 'badKey' | 'credit' | 'model' | 'refused' | 'blind' | 'empty' | 'bad' | 'read'
const WHY: Record<string, Trouble> = {
  'storage.answer': 'read',
  'storage.cache': 'read',
  'ai.response': 'bad',
  'content.missing': 'read',
  'explain.key': 'key',
  offline: 'offline',
  'openrouter.busy': 'busy',
  'openrouter.key': 'badKey',
  'openrouter.credit': 'credit',
  'openrouter.refused': 'model',
  content: 'refused',
  'explain.blind': 'blind',
  'explain.empty': 'empty',
}
export const troubleOf = (code: string): Trouble => WHY[code] ?? 'bad'
/** 短的，放在提示里 */
export const whyNot = (code: string, t: TFunction<'explain'>): string => t(`why.${troubleOf(code)}`)

/** 去设置里才能解决的 */
export const inSettings = (x: Trouble): 'keys' | 'models' | null => (x === 'key' || x === 'badKey' || x === 'credit' ? 'keys' : x === 'model' || x === 'blind' ? 'models' : null)
/** 再试一次可能就好的 */
export const canRetry = (x: Trouble): boolean => x !== 'key' && x !== 'badKey' && x !== 'credit' && x !== 'blind' && x !== 'empty'
